package com.jaaukya.app

import android.app.Activity
import android.content.Intent
import android.speech.RecognizerIntent
import android.speech.tts.TextToSpeech
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jaaukya.app.network.AwsGatewayClient
import com.jaaukya.app.ui.*
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.util.Locale

data class CompanionBubble(
    val id: String = newId(),
    val isParent: Boolean,
    val text: String,
    val analysis: ConcernAnalysis? = null,
)

/**
 * 1-on-1 interactive, interruptible voice & text companion for parents reviewing a trip proposal.
 * Tapping Interrupt/Mic or sending a new message immediately stops TTS and cancels any in-flight request.
 */
@Composable
fun ParentCompanionChat(
    trip: Trip,
    versionNumber: Int? = null,
    aws: AwsGatewayClient,
    onQuestion: (String) -> Unit = {},
    onSendFeedback: (suspend (Feedback) -> Result<Feedback>)? = null,
    modifier: Modifier = Modifier,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var language by rememberSaveable(trip.id) { mutableStateOf("hi-IN") }
    var draft by rememberSaveable(trip.id) { mutableStateOf("") }
    var voiceReplyEnabled by rememberSaveable(trip.id) { mutableStateOf(false) }
    var isSpeaking by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var activeJob by remember { mutableStateOf<Job?>(null) }
    var sending by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf("") }
    val messages = remember(trip.id) {
        mutableStateListOf(
            CompanionBubble(
                isParent = false,
                text = "Namaste! Ask me anything about ${trip.title} in Hindi, English, Bengali, or Hinglish — you can interrupt me anytime.",
            ),
        )
    }

    val listState = rememberLazyListState()
    LaunchedEffect(messages.size) { listState.scrollToItem(messages.lastIndex) }

    fun sendFeedback(feedback: Feedback) {
        val submit = onSendFeedback ?: return
        if (sending) return
        sending = true
        notice = "Sending…"
        scope.launch {
            notice = submit(feedback).fold(
                onSuccess = { "Sent to the organiser for v$versionNumber." },
                onFailure = { it.message ?: "Couldn’t send this request." },
            )
            sending = false
        }
    }

    var tts by remember { mutableStateOf<TextToSpeech?>(null) }
    DisposableEffect(context) {
        var engine: TextToSpeech? = null
        engine = TextToSpeech(context) { status ->
            if (status == TextToSpeech.SUCCESS) {
                tts = engine
            }
        }
        onDispose {
            engine.stop()
            engine.shutdown()
        }
    }

    fun interruptNow() {
        tts?.stop()
        isSpeaking = false
        activeJob?.cancel()
        activeJob = null
        busy = false
    }

    fun speak(text: String, lang: String) {
        if (!voiceReplyEnabled) return
        val engine = tts ?: return
        val locale = when (lang) {
            "hi-IN", "hinglish" -> Locale("hi", "IN")
            "bn-IN" -> Locale("bn", "IN")
            else -> Locale("en", "IN")
        }
        engine.language = locale
        isSpeaking = true
        engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, newId())
    }

    fun ask(questionText: String, reset: Boolean = false) {
        val cleaned = questionText.trim().take(500)
        if (cleaned.isBlank()) return
        interruptNow()
        draft = ""
        onQuestion(cleaned)
        notice = ""
        messages.add(CompanionBubble(isParent = true, text = cleaned))
        busy = true
        activeJob = scope.launch {
            val result = if (aws.isConfigured && (versionNumber != null || trip.revision > 0)) {
                aws.askConcern(trip, cleaned, language, versionNumber, resetConversation = reset)
            } else {
                Result.success(matchConcernLocally(trip, cleaned, language))
            }
            result.onSuccess { analysis ->
                messages.add(CompanionBubble(isParent = false, text = analysis.answerSummary, analysis = analysis))
                speak(analysis.answerSummary, language)
            }.onFailure { err ->
                // A failed access check must not be answered from a cached proposal.
                notice = err.message ?: "Couldn’t check this version. Please try again."
            }
            busy = false
        }
    }

    val voiceLauncher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { res ->
        if (res.resultCode == Activity.RESULT_OK) {
            val spoken = res.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull().orEmpty()
            if (spoken.isNotBlank()) ask(spoken)
        }
    }

    fun launchMic() {
        interruptNow()
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(
                RecognizerIntent.EXTRA_LANGUAGE,
                when (language) {
                    "hi-IN", "hinglish" -> "hi-IN"
                    "bn-IN" -> "bn-IN"
                    else -> "en-IN"
                },
            )
            putExtra(RecognizerIntent.EXTRA_PROMPT, "Ask about ${trip.title}…")
        }
        runCatching { voiceLauncher.launch(intent) }
            .onFailure { notice = "Voice input isn't available on this device — type below instead." }
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .imePadding(),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        // Language & Voice Controls
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            supportedLanguages.forEach { (code, label) ->
                DarkFilterPill(label, language == code, { language = code })
            }
            Surface(
                onClick = {
                    voiceReplyEnabled = !voiceReplyEnabled
                    if (!voiceReplyEnabled) interruptNow()
                },
                shape = CircleShape,
                color = if (voiceReplyEnabled) JaauKyaColors.PastelMint else JaauKyaColors.Canvas,
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Icon(
                        if (voiceReplyEnabled) Icons.Rounded.VolumeUp else Icons.Rounded.VolumeOff,
                        contentDescription = "Toggle voice reply",
                        tint = JaauKyaColors.Charcoal,
                        modifier = Modifier.size(16.dp),
                    )
                    Text(if (voiceReplyEnabled) "Voice on" else "Muted", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }
            }
        }

        if (isSpeaking || busy) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(JaauKyaColors.CoralSoft)
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    if (busy) "SafarSaathi is checking the plan…" else "SafarSaathi is speaking…",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    color = JaauKyaColors.CoralDeep,
                )
                CoralPillButton(
                    text = "Interrupt",
                    leadingIcon = Icons.Rounded.Stop,
                    onClick = ::interruptNow,
                    soft = false,
                )
            }
        }

        if (notice.isNotBlank()) {
            Text(notice, fontSize = 11.sp, color = JaauKyaColors.StatusAmber)
        }

        // Conversation Stream
        LazyColumn(
            state = listState,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 220.dp, max = 380.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            items(messages, key = { it.id }) { msg ->
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = if (msg.isParent) Alignment.End else Alignment.Start,
                ) {
                    Surface(
                        shape = RoundedCornerShape(18.dp),
                        color = if (msg.isParent) JaauKyaColors.Charcoal else JaauKyaColors.SurfaceWhite,
                        modifier = Modifier.widthIn(max = 310.dp),
                    ) {
                        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(
                                text = msg.text,
                                fontSize = 14.sp,
                                color = if (msg.isParent) Color.White else JaauKyaColors.Charcoal,
                            )
                            val analysis = msg.analysis
                            if (analysis != null) {
                                val status = when (analysis.groundingStatus) {
                                    "RECORDED" -> "From the checklist"
                                    "NEEDS_RECHECK" -> "Check again"
                                    "TIMING_CONFLICT" -> "Times overlap"
                                    else -> "Still to confirm"
                                }
                                Text(status, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                                analysis.citations.forEach { citation ->
                                    Text("${citation.question} · ${citation.answerText} — ${citation.owner} (${citation.date}) · ${citation.source}",
                                        fontSize = 12.sp, color = JaauKyaColors.Muted)
                                }
                                analysis.backupOptionHighlight?.let { backup ->
                                    Column(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(12.dp))
                                            .background(JaauKyaColors.PastelMint)
                                            .padding(10.dp),
                                    ) {
                                        Text("Prepared Plan B · ${backup.label}", fontWeight = FontWeight.ExtraBold, fontSize = 11.sp, color = JaauKyaColors.StatusGreen)
                                        Text(backup.detail, fontSize = 12.sp, color = JaauKyaColors.Charcoal)
                                        backup.reviewNote?.takeIf { it.isNotBlank() }?.let { note ->
                                            Text(note, fontSize = 11.sp, color = JaauKyaColors.Muted)
                                        }
                                    }
                                }
                                analysis.suggestedChangePreview?.let { change ->
                                    Column(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(12.dp))
                                            .background(JaauKyaColors.PastelCream)
                                            .padding(10.dp),
                                        verticalArrangement = Arrangement.spacedBy(4.dp),
                                    ) {
                                        Text("Suggested change · ${change.field}", fontWeight = FontWeight.ExtraBold, fontSize = 11.sp, color = JaauKyaColors.CoralDeep)
                                        Text("${change.currentValue} → ${change.requestedValue}", fontWeight = FontWeight.Bold, fontSize = 12.sp, color = JaauKyaColors.Charcoal)
                                        Text(change.impactNote, fontSize = 11.sp, color = JaauKyaColors.Muted)
                                        if (onSendFeedback != null) {
                                            CoralPillButton(
                                                text = "Send request to organiser",
                                                soft = true,
                                                onClick = {
                                                    sendFeedback(Feedback(
                                                        item = change.field.ifBlank { "Plan" }.take(60),
                                                        text = change.requestedValue.take(500),
                                                        action = "Change",
                                                    ))
                                                },
                                            )
                                        }
                                    }
                                }
                                analysis.suggestedChecklistTask?.takeIf { analysis.suggestedChangePreview == null }?.let { task ->
                                    if (onSendFeedback != null) {
                                        Text(task.question, fontSize = 12.sp)
                                        CoralPillButton(
                                            text = "Ask the organiser",
                                            soft = true,
                                            onClick = {
                                                sendFeedback(Feedback(item = task.item.ifBlank { "Plan" }.take(60), text = task.question.take(500), action = "Ask"))
                                            },
                                        )
                                    }
                                }
                                if (analysis.followUpPrompts.isNotEmpty()) {
                                    Row(
                                        modifier = Modifier.horizontalScroll(rememberScrollState()),
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    ) {
                                        analysis.followUpPrompts.take(3).forEach { prompt ->
                                            Surface(
                                                onClick = { ask(prompt) },
                                                shape = CircleShape,
                                                color = JaauKyaColors.PastelSky,
                                            ) {
                                                Text(
                                                    text = prompt,
                                                    fontSize = 11.sp,
                                                    fontWeight = FontWeight.SemiBold,
                                                    color = JaauKyaColors.Charcoal,
                                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        // Composer with Speak / Interrupt Mic + Send
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            CircleIconButton(
                icon = Icons.Rounded.Mic,
                contentDescription = "Speak or interrupt",
                containerColor = JaauKyaColors.CoralSoft,
                iconTint = JaauKyaColors.CoralDeep,
                onClick = ::launchMic,
            )
            OutlinedTextField(
                value = draft,
                onValueChange = { draft = it.take(400) },
                placeholder = { Text("Ask in Hindi, English, Bengali…") },
                singleLine = true,
                shape = CircleShape,
                modifier = Modifier.weight(1f),
            )
            CircleIconButton(
                icon = Icons.AutoMirrored.Rounded.Send,
                contentDescription = "Ask",
                containerColor = JaauKyaColors.Coral,
                iconTint = Color.White,
                onClick = { ask(draft) },
            )
        }
    }
}
