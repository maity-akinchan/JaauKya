package com.jaaukya.app.ui.screens

import com.jaaukya.app.*
import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*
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
import androidx.compose.material.icons.automirrored.rounded.VolumeOff
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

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
    quickPrompts: List<String> = emptyList(),
    externalQuestion: String? = null,
    onExternalQuestionHandled: () -> Unit = {},
    onQuestion: (String) -> Unit = {},
    onSendFeedback: (suspend (Feedback) -> Result<Feedback>)? = null,
    modifier: Modifier = Modifier,
) {
    val scope = rememberCoroutineScope()
    var voiceSettings by rememberSaveable(trip.id) { mutableStateOf(false) }
    var language by rememberSaveable(trip.id) { mutableStateOf("hi-IN") }
    var draft by rememberSaveable(trip.id) { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var activeJob by remember { mutableStateOf<Job?>(null) }
    var sending by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf("") }
    val messages = remember(trip.id) {
        mutableStateListOf(
            CompanionBubble(
                isParent = false,
                text = "What would you like to check about ${trip.title}?",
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

    fun cancelActiveJob() {
        activeJob?.cancel()
        activeJob = null
        busy = false
    }

    lateinit var ask: (String, Boolean) -> Unit

    val voice = rememberHandsFreeVoiceAgent(
        language = language,
        onFinalUtterance = { spoken -> ask(spoken, false) },
        onInterimTranscript = { interim -> draft = interim },
        onInterrupt = ::cancelActiveJob,
        onNotice = { notice = it },
    )
    val handsFree by voice.handsFree
    val voiceReplyEnabled by voice.voiceEnabled
    val listening by voice.listening
    val isSpeaking by voice.isSpeaking

    ask = { questionText: String, reset: Boolean ->
        val cleaned = questionText.trim().take(500)
        if (cleaned.isNotBlank()) {
            cancelActiveJob()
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
                    if (analysis.modelSource == "deterministic-fallback") notice = "Using saved trip details"
                    voice.speak(analysis.answerSummary, language)
                }.onFailure { err ->
                    // A failed access check must not be answered from a cached proposal.
                    notice = err.message ?: "Couldn’t check this version. Please try again."
                    voice.notifyAfterTurnError()
                }
                busy = false
            }
        }
    }

    LaunchedEffect(externalQuestion) {
        val q = externalQuestion?.trim().orEmpty()
        if (q.isNotEmpty()) {
            ask(q, false)
            onExternalQuestionHandled()
        }
    }

    Column(
        modifier = modifier
            .fillMaxWidth()
            .imePadding(),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        val engaged = handsFree || listening || isSpeaking || busy
        Column(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(26.dp))
                .background(androidx.compose.ui.graphics.Brush.verticalGradient(
                    listOf(JaauKyaColors.Charcoal, Color(0xFF213839),
                        if (engaged) JaauKyaColors.Coral else Color(0xFF824931))))
                .padding(14.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
        ) {
            Text("Safar Saathi", color = Color.White, fontWeight = FontWeight.Bold)
            Text(trip.title, color = Color.White, fontSize = 12.sp, maxLines = 1)
            Row(verticalAlignment = Alignment.CenterVertically) {
                Button(onClick = { voice.toggleHandsFree() },
                    colors = ButtonDefaults.buttonColors(containerColor = JaauKyaColors.Charcoal)) {
                    Icon(if (handsFree) Icons.Rounded.CallEnd else Icons.Rounded.Call, null)
                    Spacer(Modifier.width(6.dp))
                    Text(if (handsFree) "End call" else "Talk")
                }
                IconButton(onClick = { voiceSettings = !voiceSettings }) {
                    Icon(Icons.Rounded.Tune, "Voice and language", tint = Color.White)
                }
            }
        }
        if (voiceSettings) Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            supportedLanguages.forEach { (code, label) ->
                DarkFilterPill(label, language == code, {
                    voice.interruptNow(false)
                    language = code
                })
            }
            Surface(
                onClick = { voice.toggleVoiceReplies() },
                shape = CircleShape,
                color = if (voiceReplyEnabled) JaauKyaColors.PastelMint else JaauKyaColors.Canvas,
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp),
                ) {
                    Icon(
                        if (voiceReplyEnabled) Icons.AutoMirrored.Rounded.VolumeUp else Icons.AutoMirrored.Rounded.VolumeOff,
                        contentDescription = "Toggle voice reply",
                        tint = JaauKyaColors.Charcoal,
                        modifier = Modifier.size(16.dp),
                    )
                    Text(if (voiceReplyEnabled) "Voice on" else "Muted", fontSize = 11.sp, fontWeight = FontWeight.Bold)
                }
            }
            LiveVoiceButton(
                aws = aws,
                language = language,
                tripId = trip.id,
                version = versionNumber,
                onFallbackHandsFree = { if (!handsFree) voice.toggleHandsFree() },
                onStart = { if (handsFree) voice.toggleHandsFree() else voice.interruptNow(false) },
            )
        }

        if (handsFree || listening || isSpeaking) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(if (listening) JaauKyaColors.PastelMint else JaauKyaColors.CoralSoft)
                    .padding(horizontal = 12.dp, vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Text(
                    when {
                        busy -> "Checking the plan…"
                        isSpeaking -> "Speaking… tap Interrupt to talk"
                        listening -> "Listening… speak naturally"
                        else -> "Live voice active"
                    },
                    modifier = Modifier.weight(1f),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (listening) JaauKyaColors.StatusGreen else JaauKyaColors.CoralDeep,
                )
                CoralPillButton(
                    text = if (isSpeaking || busy) "Interrupt" else "Stop",
                    leadingIcon = Icons.Rounded.Stop,
                    onClick = { voice.interruptNow(true) },
                    soft = false,
                )
            }
        }

        if (notice.isNotBlank()) {
            Text(notice, fontSize = 11.sp, color = JaauKyaColors.StatusAmber)
        }

        if (quickPrompts.isNotEmpty() && messages.size <= 1) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                quickPrompts.take(4).forEach { prompt ->
                    Surface(
                        onClick = { ask(prompt, false) },
                        shape = CircleShape,
                        color = JaauKyaColors.Canvas,
                    ) {
                        Text(
                            text = prompt,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = JaauKyaColors.Charcoal,
                        )
                    }
                }
            }
        }

        // Conversation Stream
        LazyColumn(
            state = listState,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(min = 104.dp, max = 380.dp),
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
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .horizontalScroll(rememberScrollState()),
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    ) {
                                        analysis.followUpPrompts.take(3).forEach { followUp ->
                                            Surface(
                                                onClick = { ask(followUp, false) },
                                                shape = CircleShape,
                                                color = JaauKyaColors.Canvas,
                                            ) {
                                                Text(
                                                    text = followUp,
                                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                                                    fontSize = 11.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    color = JaauKyaColors.Charcoal,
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
                icon = if (listening) Icons.Rounded.Stop else Icons.Rounded.Mic,
                contentDescription = if (listening) "Send spoken question" else "Speak or interrupt",
                containerColor = if (listening) JaauKyaColors.StatusGreen else JaauKyaColors.CoralSoft,
                iconTint = if (listening) Color.White else JaauKyaColors.CoralDeep,
                onClick = { voice.toggleMic() },
            )
            OutlinedTextField(
                value = draft,
                onValueChange = { draft = it.take(400) },
                placeholder = { Text(if (listening) "Listening…" else "Ask in Hindi, English, Bengali…") },
                singleLine = true,
                shape = CircleShape,
                modifier = Modifier.weight(1f),
            )
            CircleIconButton(
                icon = Icons.AutoMirrored.Rounded.Send,
                contentDescription = "Ask",
                containerColor = JaauKyaColors.Coral,
                iconTint = Color.White,
                onClick = { ask(draft, false) },
            )
        }
    }
}
