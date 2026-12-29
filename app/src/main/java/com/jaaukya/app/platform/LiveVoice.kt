package com.jaaukya.app.platform

import com.jaaukya.app.*
import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*
import android.Manifest
import android.annotation.SuppressLint
import android.content.pm.PackageManager
import android.media.*
import android.os.Handler
import android.os.Looper
import android.util.Base64
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Call
import androidx.compose.material.icons.rounded.CallEnd
import androidx.compose.material.icons.rounded.Mic
import androidx.compose.material.icons.rounded.MicOff
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.LifecycleOwner
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import okhttp3.*
import okio.ByteString
import org.json.JSONObject
import java.util.Locale
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

private class LiveCall(private val ticket: JSONObject, private val onState: (String) -> Unit) {
    private val running = AtomicBoolean(true)
    private val muted = AtomicBoolean(false)
    private val handler = Handler(Looper.getMainLooper())
    private val audioQueue = LinkedBlockingQueue<ByteArray>(64)
    private val client = OkHttpClient.Builder().readTimeout(0, TimeUnit.MILLISECONDS).build()
    @Volatile private var socket: WebSocket? = null
    @Volatile private var record: AudioRecord? = null
    @Volatile private var track: AudioTrack? = null
    private val connected = AtomicBoolean(false)
    private fun state(s: String) { handler.post { onState(s) } }

    fun setMuted(value: Boolean) { muted.set(value) }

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
                    if (n > 0 && !muted.get() && ws.queueSize() < 256000) {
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
internal fun LiveVoiceButton(
    aws: AwsGatewayClient,
    language: String,
    tripId: String? = null,
    version: Int? = null,
    onFallbackHandsFree: (() -> Unit)? = null,
    onStart: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var call by remember { mutableStateOf<LiveCall?>(null) }
    var state by remember { mutableStateOf("") }
    var muted by remember { mutableStateOf(false) }
    var elapsedSec by remember { mutableIntStateOf(0) }
    var consent by remember { mutableStateOf(false) }
    var generation by remember { mutableIntStateOf(0) }

    fun end() {
        generation++
        call?.stop()
        call = null
        muted = false
        elapsedSec = 0
        state = ""
    }

    fun failToHandsFreeOrNotice(message: String) {
        call?.stop()
        call = null
        muted = false
        elapsedSec = 0
        if (onFallbackHandsFree != null) {
            state = "Switched to hands-free voice"
            onFallbackHandsFree()
        } else {
            state = message
        }
    }

    fun begin() {
        onStart()
        state = "Connecting"
        muted = false
        elapsedSec = 0
        val run = ++generation
        scope.launch {
            val ticket = aws.liveVoiceTicket(language, tripId, version).getOrNull()
            if (run != generation) return@launch
            if (ticket == null) {
                failToHandsFreeOrNotice("Live audio unavailable")
                return@launch
            }
            val session = LiveCall(ticket) { next ->
                if (run == generation) {
                    if (next == "Live voice unavailable") {
                        failToHandsFreeOrNotice(next)
                    } else {
                        state = next
                        if (next != "Listening") { call?.stop(); call = null }
                    }
                }
            }
            call = session
            session.start()
            delay(15000)
            if (run == generation && state == "Connecting") {
                failToHandsFreeOrNotice("Live audio unavailable")
                return@launch
            }
            delay(285000)
            if (run == generation) end()
        }
    }

    LaunchedEffect(state) {
        if (state == "Listening") {
            elapsedSec = 0
            while (state == "Listening") {
                delay(1000)
                elapsedSec++
            }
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

    val active = call != null || state == "Connecting"
    if (active) {
        Row(
            modifier = Modifier
                .clip(RoundedCornerShape(18.dp))
                .background(JaauKyaColors.Charcoal)
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Column {
                val timer = "%02d:%02d".format(Locale.ROOT, elapsedSec / 60, elapsedSec % 60)
                Text(
                    text = if (state == "Connecting") "Connecting live audio…" else if (muted) "Muted · $timer" else "Listening live · $timer",
                    color = Color.White,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                )
                Text(
                    text = "Speak naturally to interrupt",
                    color = Color.White.copy(alpha = 0.7f),
                    fontSize = 10.sp,
                )
            }
            if (state == "Listening") {
                IconButton(
                    onClick = {
                        muted = !muted
                        call?.setMuted(muted)
                    },
                    modifier = Modifier
                        .size(34.dp)
                        .clip(CircleShape)
                        .background(if (muted) JaauKyaColors.CoralDeep else Color.White.copy(alpha = 0.14f)),
                ) {
                    Icon(
                        if (muted) Icons.Rounded.MicOff else Icons.Rounded.Mic,
                        contentDescription = if (muted) "Unmute" else "Mute",
                        tint = Color.White,
                        modifier = Modifier.size(16.dp),
                    )
                }
            }
            Button(
                onClick = { end() },
                colors = ButtonDefaults.buttonColors(containerColor = Color(0xFFC0392B)),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
            ) {
                Icon(Icons.Rounded.CallEnd, null, modifier = Modifier.size(15.dp))
                Spacer(Modifier.width(4.dp))
                Text("End", fontSize = 11.sp, fontWeight = FontWeight.Bold)
            }
        }
    } else {
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Surface(
                onClick = { consent = true },
                shape = CircleShape,
                color = JaauKyaColors.Charcoal,
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    Icon(Icons.Rounded.Call, null, tint = JaauKyaColors.Coral, modifier = Modifier.size(15.dp))
                    Text("Live audio", color = Color.White, fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }
            }
            if (state.isNotBlank()) {
                Text(state, fontSize = 10.sp, color = JaauKyaColors.StatusAmber)
            }
        }
    }

    if (consent) AlertDialog(
        onDismissRequest = { consent = false },
        title = { Text("Start live audio call?") },
        text = { Text("Microphone audio streams while connected. You can mute or end anytime.") },
        confirmButton = {
            TextButton(onClick = {
                consent = false
                if (ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) begin()
                else permission.launch(Manifest.permission.RECORD_AUDIO)
            }) { Text("Start") }
        },
        dismissButton = { TextButton(onClick = { consent = false }) { Text("Cancel") } },
    )
}
