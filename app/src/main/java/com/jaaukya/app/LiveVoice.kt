package com.jaaukya.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.media.*
import android.os.Handler
import android.os.Looper
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import com.jaaukya.app.network.AwsGatewayClient
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import okhttp3.*
import okio.ByteString
import org.json.JSONObject
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.TimeUnit

private class LiveCall(private val ticket: JSONObject, private val onState: (String) -> Unit) {
    private val running = AtomicBoolean(true)
    private val handler = Handler(Looper.getMainLooper())
    private val audioQueue = LinkedBlockingQueue<ByteArray>(64)
    private val client = OkHttpClient.Builder().readTimeout(0, TimeUnit.MILLISECONDS).build()
    @Volatile private var socket: WebSocket? = null
    @Volatile private var record: AudioRecord? = null
    @Volatile private var track: AudioTrack? = null
    private val connected = AtomicBoolean(false)
    private fun state(s: String) { handler.post { onState(s) } }
    fun start() {
        val url = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained?access_token=" +
            android.net.Uri.encode(ticket.getString("token"))
        socket = client.newWebSocket(Request.Builder().url(url).build(), object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                if (!running.get()) { webSocket.cancel(); return }
                webSocket.send(JSONObject().put("setup", JSONObject().put("model", "models/" + ticket.getString("model"))).toString())
            }
            override fun onMessage(webSocket: WebSocket, bytes: ByteString) = onMessage(webSocket, bytes.utf8())
            override fun onMessage(webSocket: WebSocket, text: String) {
                if (!running.get()) return
                try {
                    val msg = JSONObject(text)
                    if (msg.has("setupComplete") && connected.compareAndSet(false, true)) {
                        startAudio(webSocket); state("Listening")
                    }
                    if (msg.has("goAway")) { stop(); state("Call ended"); return }
                    val server = msg.optJSONObject("serverContent") ?: return
                    if (server.optBoolean("interrupted")) {
                        audioQueue.clear()
                        runCatching { track?.pause(); track?.flush(); track?.play() }
                    }
                    val parts = server.optJSONObject("modelTurn")?.optJSONArray("parts") ?: return
                    for (i in 0 until parts.length()) {
                        val data = parts.optJSONObject(i)?.optJSONObject("inlineData") ?: continue
                        if (data.optString("mimeType").startsWith("audio/pcm")) {
                            audioQueue.offer(Base64.decode(data.getString("data"), Base64.DEFAULT))
                        }
                    }
                } catch (_: Exception) { stop(); state("Live voice unavailable") }
            }
            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                if (running.get()) { stop(); state("Live voice unavailable") }
            }
            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                if (running.get()) { stop(); state("Call ended") }
            }
        })
    }
    @SuppressLint("MissingPermission")
    private fun startAudio(ws: WebSocket) {
        Thread {
            var mic: AudioRecord? = null
            try {
                val buffer = AudioRecord.getMinBufferSize(16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT).coerceAtLeast(3200)
                val input = AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, 16000, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, buffer)
                mic = input
                record = input
                if (!running.get()) return@Thread
                input.startRecording()
                val data = ByteArray(1600)
                while (running.get()) {
                    val n = input.read(data, 0, data.size)
                    if (n > 0 && ws.queueSize() < 256000) {
                        val audio = JSONObject().put("data", Base64.encodeToString(data, 0, n, Base64.NO_WRAP)).put("mimeType", "audio/pcm;rate=16000")
                        ws.send(JSONObject().put("realtimeInput", JSONObject().put("audio", audio)).toString())
                    } else if (n < 0) break
                }
            } catch (_: Exception) { if (running.get()) { stop(); state("Microphone unavailable") } }
            finally { runCatching { mic?.stop() }; runCatching { mic?.release() }; record = null }
        }.start()
        Thread {
            var output: AudioTrack? = null
            try {
                val buffer = AudioTrack.getMinBufferSize(24000, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT).coerceAtLeast(4800)
                val player = AudioTrack(AudioManager.STREAM_MUSIC, 24000, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT, buffer, AudioTrack.MODE_STREAM)
                output = player; track = player
                if (!running.get()) return@Thread
                player.play()
                while (running.get()) {
                    val bytes = audioQueue.poll(100, TimeUnit.MILLISECONDS) ?: continue
                    player.write(bytes, 0, bytes.size)
                }
            } catch (_: Exception) { if (running.get()) { stop(); state("Speaker unavailable") } }
            finally { runCatching { output?.release() }; track = null }
        }.start()
    }
    fun stop() {
        if (!running.compareAndSet(true, false)) return
        audioQueue.clear()
        runCatching { record?.stop() }
        runCatching { track?.pause(); track?.flush() }
        socket?.cancel(); client.dispatcher.executorService.shutdown(); client.connectionPool.evictAll()
    }
}

@Composable
internal fun LiveVoiceButton(aws: AwsGatewayClient, language: String, tripId: String? = null, version: Int? = null, onStart: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var call by remember { mutableStateOf<LiveCall?>(null) }
    var state by remember { mutableStateOf("") }
    var consent by remember { mutableStateOf(false) }
    var generation by remember { mutableIntStateOf(0) }
    fun end() { generation++; call?.stop(); call = null; state = "" }
    fun begin() {
        onStart(); state = "Connecting"; val run = ++generation
        scope.launch {
            val ticket = aws.liveVoiceTicket(language, tripId, version).getOrNull()
            if (run != generation) return@launch
            if (ticket == null) { state = "Live voice unavailable"; return@launch }
            val session = LiveCall(ticket) { next ->
                if (run == generation) {
                    state = next
                    if (next != "Listening") { call?.stop(); call = null }
                }
            }
            call = session; session.start()
            delay(15000)
            if (run == generation && state == "Connecting") { end(); state = "Live voice unavailable"; return@launch }
            delay(285000)
            if (run == generation) end()
        }
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) begin() else state = "Microphone permission needed"
    }
    DisposableEffect(language, tripId, version) {
        val owner = context as? LifecycleOwner
        val observer = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_STOP) end() }
        owner?.lifecycle?.addObserver(observer)
        onDispose { owner?.lifecycle?.removeObserver(observer); end() }
    }
    Column {
        Button(onClick = { if (call != null || state == "Connecting") end() else consent = true }) {
            Text(if (call != null || state == "Connecting") "End live voice" else "Live voice")
        }
        if (state.isNotBlank()) Text(if (state == "Listening") "Listening · interrupt anytime" else state, style = MaterialTheme.typography.labelSmall)
    }
    if (consent) AlertDialog(
        onDismissRequest = { consent = false },
        title = { Text("Start live voice?") },
        text = { Text("Microphone audio is sent to the voice service during this conversation. End the call anytime.") },
        confirmButton = { TextButton(onClick = {
            consent = false
            if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) begin()
            else permission.launch(Manifest.permission.RECORD_AUDIO)
        }) { Text("Start") } },
        dismissButton = { TextButton(onClick = { consent = false }) { Text("Cancel") } },
    )
}
