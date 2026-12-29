package com.jaaukya.app.ui.screens.social

import com.jaaukya.app.*
import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.region.*
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.automirrored.rounded.VolumeOff
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.snapshots.SnapshotStateList
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

internal data class GuideTurn(
    val id: String,
    val fromUser: Boolean,
    val text: String,
    val analysis: ConcernAnalysis? = null,
)

@Composable
internal fun ColumnScope.SocialSafarSaathiPane(
    aws: AwsGatewayClient,
    trips: List<Trip>,
    guideTurns: SnapshotStateList<GuideTurn>,
    taggedTrip: Trip?,
    onTaggedTripChange: (Trip?) -> Unit,
    guideLang: String,
    onGuideLangChange: (String) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var showTripPicker by rememberSaveable { mutableStateOf(false) }
    var tripSearch by rememberSaveable { mutableStateOf("") }
    var pendingTripQuestion by rememberSaveable { mutableStateOf("") }
    var guideDraft by remember { mutableStateOf("") }
    var guideBusy by remember { mutableStateOf(false) }
    var guideNotice by remember { mutableStateOf("") }
    var guideJob by remember { mutableStateOf<Job?>(null) }

    fun cancelGuideJob() {
        guideJob?.cancel()
        guideJob = null
        guideBusy = false
    }

    lateinit var sendGuideVoice: (String) -> Unit
    val guideVoice = rememberHandsFreeVoiceAgent(
        language = guideLang,
        onFinalUtterance = { spoken -> sendGuideVoice(spoken) },
        onInterimTranscript = { interim -> guideDraft = interim },
        onInterrupt = ::cancelGuideJob,
        onNotice = { guideNotice = it },
    )
    val guideHandsFree by guideVoice.handsFree
    val guideVoiceOn by guideVoice.voiceEnabled
    val guideListening by guideVoice.listening
    val guideSpeaking by guideVoice.isSpeaking

    DisposableEffect(Unit) {
        onDispose {
            guideVoice.interruptNow(false)
            cancelGuideJob()
        }
    }

    fun sendGuide(raw: String) {
        val text = raw.trim()
        if (text.isBlank()) return
        cancelGuideJob()
        guideDraft = ""
        guideNotice = ""
        guideTurns.add(GuideTurn(newId(), true, text))

        val matched = matchTripsFromUtterance(text, trips, taggedTrip?.id)
        var activeTrip = taggedTrip
        var questionToAsk = text.replace(Regex("#trip\\b", RegexOption.IGNORE_CASE), "").trim().ifBlank { text }

        when (matched) {
            is TripMatchResult.ListTrips -> {
                showTripPicker = true
                val names = trips.take(4).joinToString(", ") { it.title }
                val reply = if (trips.isNotEmpty()) {
                    "You have ${trips.size} trip${if (trips.size == 1) "" else "s"}: $names. Which one would you like to talk about?"
                } else {
                    "You don't have any trips available yet. Create or open a trip first, then ask me here."
                }
                guideTurns.add(GuideTurn("pick-${newId()}", false, reply))
                guideVoice.speak(reply, guideLang)
                return
            }
            is TripMatchResult.Ambiguous -> {
                showTripPicker = true
                val names = matched.matches.joinToString(" or ") { it.title }
                val reply = "I found more than one match: $names. Which trip did you mean?"
                guideTurns.add(GuideTurn("amb-${newId()}", false, reply))
                guideVoice.speak(reply, guideLang)
                return
            }
            is TripMatchResult.SelectTrip -> {
                activeTrip = matched.trip
                onTaggedTripChange(matched.trip)
                if (matched.question.isBlank()) {
                    val reply = "Switched to ${matched.trip.title}. What would you like to check or plan?"
                    guideTurns.add(GuideTurn("ctx-${newId()}", false, reply))
                    guideVoice.speak(reply, guideLang)
                    return
                }
                questionToAsk = matched.question
            }
            is TripMatchResult.None -> {
                questionToAsk = matched.question
            }
        }

        val targetTrip = activeTrip
        if (targetTrip == null) {
            pendingTripQuestion = questionToAsk
            showTripPicker = true
            val names = trips.take(3).joinToString(", ") { it.title }
            val reply = if (trips.isNotEmpty()) {
                "Which trip should I check? Say or tap $names."
            } else {
                "Create or open a trip first, then ask me here."
            }
            guideTurns.add(GuideTurn("pick-${newId()}", false, reply))
            guideVoice.speak(reply, guideLang)
            return
        }

        val autoSelectedPrefix = if (matched is TripMatchResult.SelectTrip) "Checking ${targetTrip.title} — " else ""
        guideBusy = true
        guideJob = scope.launch {
            aws.askConcern(targetTrip, questionToAsk, guideLang, allowTripEdits = true)
                .onSuccess { ans ->
                    val reply = "$autoSelectedPrefix${ans.answerSummary}"
                    guideTurns.add(GuideTurn(newId(), false, reply, analysis = ans))
                    guideVoice.speak(reply, guideLang)
                }
                .onFailure {
                    val fallback = matchConcernLocally(targetTrip, questionToAsk, guideLang)
                    val reply = "$autoSelectedPrefix${fallback.answerSummary}"
                    guideTurns.add(GuideTurn(newId(), false, reply, analysis = fallback))
                    guideVoice.speak(reply, guideLang)
                }
            guideBusy = false
        }
    }
    sendGuideVoice = ::sendGuide

    Row(
        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        supportedLanguages.forEach { (code, label) ->
            DarkFilterPill(label, guideLang == code, {
                guideVoice.interruptNow(false)
                onGuideLangChange(code)
            })
        }
        Surface(
            onClick = { guideVoice.toggleVoiceReplies() },
            shape = CircleShape,
            color = if (guideVoiceOn) JaauKyaColors.PastelMint else JaauKyaColors.Canvas,
        ) {
            Box(Modifier.padding(horizontal = 10.dp, vertical = 7.dp)) {
                Icon(
                    if (guideVoiceOn) Icons.AutoMirrored.Rounded.VolumeUp else Icons.AutoMirrored.Rounded.VolumeOff,
                    contentDescription = "Toggle voice replies",
                    tint = JaauKyaColors.Charcoal,
                    modifier = Modifier.size(16.dp),
                )
            }
        }
        LiveVoiceButton(
            aws = aws,
            language = guideLang,
            tripId = taggedTrip?.id,
            onFallbackHandsFree = { if (!guideHandsFree) guideVoice.toggleHandsFree() },
            onStart = { if (guideHandsFree) guideVoice.toggleHandsFree() else guideVoice.interruptNow(false) },
        )
        Surface(
            onClick = { guideVoice.toggleHandsFree() },
            shape = CircleShape,
            color = if (guideHandsFree) JaauKyaColors.Coral else JaauKyaColors.Charcoal,
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 11.dp, vertical = 7.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Icon(
                    if (guideHandsFree) Icons.Rounded.CallEnd else Icons.Rounded.Call,
                    contentDescription = if (guideHandsFree) "End live voice" else "Start live voice",
                    tint = Color.White,
                    modifier = Modifier.size(14.dp),
                )
                Text(
                    if (guideHandsFree) "End hands-free" else "Hands-free",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = Color.White,
                )
            }
        }
    }

    if (guideHandsFree || guideListening || guideSpeaking) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(14.dp))
                .background(if (guideListening) JaauKyaColors.PastelMint else JaauKyaColors.CoralSoft)
                .padding(horizontal = 12.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                when {
                    guideBusy -> "SafarSaathi is checking your trip…"
                    guideSpeaking -> "Speaking… tap Interrupt to talk"
                    guideListening -> "Listening… say a trip name or question"
                    else -> "Live voice active"
                },
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = if (guideListening) JaauKyaColors.StatusGreen else JaauKyaColors.CoralDeep,
            )
            CoralPillButton(
                text = if (guideSpeaking || guideBusy) "Interrupt" else "Stop",
                leadingIcon = Icons.Rounded.Stop,
                onClick = { guideVoice.interruptNow(true) },
                soft = false,
            )
        }
    }
    if (guideNotice.isNotBlank()) {
        Text(guideNotice, fontSize = 11.sp, color = JaauKyaColors.StatusAmber)
    }

    Row(
        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        if (taggedTrip != null) {
            DarkFilterPill("#${taggedTrip.title} ×", true, { onTaggedTripChange(null) })
            DarkFilterPill("Change trip", false, { showTripPicker = true })
        } else {
            DarkFilterPill("#trip · Select trip", false, { sendGuide("#trip") })
        }
    }

    if (showTripPicker) {
        AlertDialog(
            onDismissRequest = { showTripPicker = false },
            title = { Text("Choose a trip") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        tripSearch,
                        { tripSearch = it },
                        singleLine = true,
                        label = { Text("Search trips") },
                    )
                    Column(Modifier.heightIn(max = 260.dp).verticalScroll(rememberScrollState())) {
                        trips.filter { "${it.title} ${it.destination}".contains(tripSearch.trim(), ignoreCase = true) }
                            .forEach { trip ->
                                TextButton(onClick = {
                                    onTaggedTripChange(trip)
                                    showTripPicker = false
                                    tripSearch = ""
                                    guideDraft = pendingTripQuestion
                                    pendingTripQuestion = ""
                                    val reply = "Selected ${trip.title}."
                                    guideTurns.add(GuideTurn(newId(), false, reply))
                                    guideVoice.speak(reply, guideLang)
                                }) { Text(trip.title.ifBlank { trip.destination }) }
                            }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showTripPicker = false }) { Text("Close") }
            },
        )
    }

    if (taggedTrip != null && guideTurns.size <= 3) {
        Row(
            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            listOf("Stay & Plan B", "Return timing", "Budget per person", "Open checks").forEach { chip ->
                Surface(
                    onClick = { sendGuide(chip) },
                    shape = CircleShape,
                    color = JaauKyaColors.SurfaceWhite,
                ) {
                    Text(
                        chip,
                        modifier = Modifier.padding(horizontal = 11.dp, vertical = 6.dp),
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Bold,
                        color = JaauKyaColors.Charcoal,
                    )
                }
            }
        }
    }
    if (guideBusy) LinearProgressIndicator(Modifier.fillMaxWidth(), color = JaauKyaColors.Coral)

    LazyColumn(
        Modifier.weight(1f).fillMaxWidth(),
        reverseLayout = true,
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        items(guideTurns.asReversed(), key = { it.id }) { turn ->
            Panel(containerColor = if (turn.fromUser) JaauKyaColors.PastelMint else JaauKyaColors.SurfaceWhite) {
                Text(if (turn.fromUser) "You" else "SafarSaathi", style = MaterialTheme.typography.labelLarge)
                Text(turn.text, fontSize = 14.sp, color = JaauKyaColors.Charcoal)
                turn.analysis?.let { analysis ->
                    Spacer(Modifier.height(6.dp))
                    val badgeText = when (analysis.groundingStatus) {
                        "RECORDED" -> "From trip record"
                        "NEEDS_RECHECK" -> "Needs recheck"
                        "TIMING_CONFLICT" -> "Timing overlap"
                        else -> "Not confirmed yet"
                    }
                    StatusPill(
                        text = badgeText,
                        backgroundColor = if (analysis.groundingStatus == "RECORDED") JaauKyaColors.PastelMint else JaauKyaColors.PastelCream,
                        contentColor = if (analysis.groundingStatus == "RECORDED") JaauKyaColors.StatusGreen else JaauKyaColors.CoralDeep,
                    )
                    analysis.backupOptionHighlight?.let { backup ->
                        Spacer(Modifier.height(6.dp))
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(JaauKyaColors.PastelMint)
                                .padding(10.dp),
                        ) {
                            Text(backup.label, fontSize = 11.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.StatusGreen)
                            Text(backup.detail, fontSize = 12.sp, color = JaauKyaColors.Charcoal)
                        }
                    }
                    if (analysis.followUpPrompts.isNotEmpty()) {
                        Spacer(Modifier.height(6.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                        ) {
                            analysis.followUpPrompts.take(3).forEach { prompt ->
                                Surface(
                                    onClick = { sendGuide(prompt) },
                                    shape = CircleShape,
                                    color = JaauKyaColors.Canvas,
                                ) {
                                    Text(
                                        prompt,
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

    Row(
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        CircleIconButton(
            icon = if (guideListening) Icons.Rounded.Stop else Icons.Rounded.Mic,
            contentDescription = if (guideListening) "Send spoken message" else "Speak to SafarSaathi",
            containerColor = if (guideListening) JaauKyaColors.StatusGreen else JaauKyaColors.CoralSoft,
            iconTint = if (guideListening) Color.White else JaauKyaColors.CoralDeep,
            onClick = { guideVoice.toggleMic() },
        )
        OutlinedTextField(
            guideDraft,
            { if (it.length <= 600) guideDraft = it },
            Modifier.weight(1f),
            placeholder = {
                Text(
                    when {
                        guideListening -> "Listening…"
                        taggedTrip != null -> "Ask about ${taggedTrip.title}…"
                        else -> "Say or type a trip name, or #trip…"
                    },
                )
            },
            maxLines = 3,
            shape = CircleShape,
        )
        CircleIconButton(
            icon = Icons.AutoMirrored.Rounded.Send,
            contentDescription = "Send",
            containerColor = JaauKyaColors.Coral,
            iconTint = Color.White,
            onClick = { sendGuide(guideDraft) },
        )
    }
}
