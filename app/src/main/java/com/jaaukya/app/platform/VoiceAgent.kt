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
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import androidx.core.content.ContextCompat
import java.util.Locale

sealed class TripMatchResult {
    data object ListTrips : TripMatchResult()
    data class SelectTrip(val trip: Trip, val question: String) : TripMatchResult()
    data class Ambiguous(val matches: List<Trip>) : TripMatchResult()
    data class None(val question: String) : TripMatchResult()
}

private val LIST_TRIP_PATTERNS = listOf(
    Regex("\\b(what|which|show|list|tell me|my)\\b.*\\btrips?\\b", RegexOption.IGNORE_CASE),
    Regex("\\btrips?\\b.*\\b(do i have|available|list|planned|shared)\\b", RegexOption.IGNORE_CASE),
    Regex("#trip\\b", RegexOption.IGNORE_CASE),
    Regex("\\b(mere|meri|mera|kaun ?se|kaun ?si|kaunse|kaunsi)\\b.*\\b(trips?|plan|yatra)\\b", RegexOption.IGNORE_CASE),
    Regex("আমার\\s*(ট্রিপ|প্ল্যান|ভ্রমণ)"),
    Regex("मेरे\\s*(ट्रिप|प्लान|यात्रा)"),
    Regex("कौन\\s*से\\s*ट्रिप"),
)

private val SELECT_ONLY_PATTERNS = listOf(
    Regex("^(?:please\\s+)?(?:select|open|choose|pick|switch to|use|talk about|let'?s talk about|tag|select trip)\\s+", RegexOption.IGNORE_CASE),
    Regex("^(?:my\\s+)?", RegexOption.IGNORE_CASE),
    Regex("\\s*(?:trip|plan|yatra|wali trip|vala trip|ka trip|ki trip|ke baare mein|ke bare mein|about|please|ko select karo|kholo|batao)\\s*$", RegexOption.IGNORE_CASE),
)

private val TRIP_STOP_WORDS = setOf(
    "the", "my", "our", "trip", "plan", "to", "for", "in", "on", "at", "about", "of",
    "me", "tell", "check", "select", "open", "switch", "talk", "is", "are", "was",
    "does", "do", "have", "has", "what", "how", "when", "where", "with", "ka", "ki",
    "ke", "mein", "me", "hai", "hain", "mera", "meri", "mere", "karo", "batao", "kholo",
    "wali", "vala", "and", "or", "can", "will", "please", "saathi", "safar", "safarsaathi",
    "winter", "summer", "family", "group",
)

private fun normalizeUtterance(text: String): String =
    text.lowercase(Locale.ROOT)
        .replace(Regex("[#@.,?!:;'\"()\\[\\]{}]+"), " ")
        .replace(Regex("\\s+"), " ")
        .trim()

private fun significantWords(text: String): List<String> =
    normalizeUtterance(text)
        .split(" ")
        .filter { it.length >= 3 && it !in TRIP_STOP_WORDS }

private fun looksLikeSelectOnly(utterance: String, trip: Trip): Boolean {
    var remainder = normalizeUtterance(utterance)
    listOf(trip.title, trip.destination, trip.origin)
        .map(::normalizeUtterance)
        .filter { it.isNotEmpty() }
        .forEach { remainder = remainder.replace(it, " ") }
    significantWords("${trip.title} ${trip.destination}").forEach { token ->
        remainder = remainder.replace(Regex("\\b${Regex.escape(token)}\\b"), " ")
    }
    SELECT_ONLY_PATTERNS.forEach { pat ->
        remainder = remainder.replace(pat, " ")
    }
    return significantWords(remainder).isEmpty()
}

/**
 * Deterministic hands-free trip matcher shared by SafarSaathi DM and voice flows.
 */
fun matchTripsFromUtterance(
    utterance: String,
    trips: List<Trip>,
    currentlySelectedId: String? = null,
): TripMatchResult {
    val cleaned = utterance.replace(Regex("#trip\\b", RegexOption.IGNORE_CASE), "").trim()
    val norm = normalizeUtterance(utterance)
    if (norm.isEmpty() || Regex("^#trip$", RegexOption.IGNORE_CASE).matches(utterance.trim())) {
        return TripMatchResult.ListTrips
    }

    val utteranceTokens = significantWords(utterance).toSet()
    val scored = trips.mapNotNull { trip ->
        val titleNorm = normalizeUtterance(trip.title)
        val destNorm = normalizeUtterance(trip.destination)
        val originNorm = normalizeUtterance(trip.origin)
        var score = 0
        if (titleNorm.isNotEmpty() && norm.contains(titleNorm)) score += 10
        if (destNorm.length >= 3 && norm.contains(destNorm)) score += 7
        if (originNorm.length >= 3 && norm.contains("from $originNorm")) score += 4
        val tripTokens = (significantWords(trip.title) + significantWords(trip.destination)).toSet()
        tripTokens.forEach { token ->
            if (token in utteranceTokens) score += 3
        }
        if (score >= 3) trip to score else null
    }.sortedByDescending { it.second }

    if (scored.isEmpty()) {
        return if (LIST_TRIP_PATTERNS.any { it.containsMatchIn(utterance) }) {
            TripMatchResult.ListTrips
        } else {
            TripMatchResult.None(cleaned.ifBlank { utterance.trim() })
        }
    }

    val topScore = scored.first().second
    val topMatches = scored.filter { it.second == topScore }.map { it.first }
    if (topMatches.size > 1) {
        val activeMatch = currentlySelectedId?.let { id -> topMatches.find { it.id == id } }
        if (activeMatch != null && !looksLikeSelectOnly(utterance, activeMatch)) {
            return TripMatchResult.SelectTrip(activeMatch, cleaned.ifBlank { utterance.trim() })
        }
        return TripMatchResult.Ambiguous(topMatches.take(4))
    }

    val best = topMatches.first()
    val question = if (looksLikeSelectOnly(utterance, best)) "" else cleaned.ifBlank { utterance.trim() }
    return TripMatchResult.SelectTrip(best, question)
}

private fun localeFor(code: String): Locale = when (code) {
    "hi-IN", "hinglish" -> Locale("hi", "IN")
    "bn-IN" -> Locale("bn", "IN")
    else -> Locale("en", "IN")
}

private fun bcp47For(code: String): String = when (code) {
    "hi-IN", "hinglish" -> "hi-IN"
    "bn-IN" -> "bn-IN"
    else -> "en-IN"
}

class HandsFreeVoiceAgentState(
    val handsFree: State<Boolean>,
    val voiceEnabled: State<Boolean>,
    val listening: State<Boolean>,
    val isSpeaking: State<Boolean>,
    private val onToggleHandsFree: () -> Unit,
    private val onToggleVoiceReplies: () -> Unit,
    private val onToggleMic: () -> Unit,
    private val onSpeak: (String, String, Boolean) -> Unit,
    private val onInterrupt: (Boolean) -> Unit,
    private val onRetryListenAfterError: () -> Unit,
) {
    fun toggleHandsFree() = onToggleHandsFree()
    fun toggleVoiceReplies() = onToggleVoiceReplies()
    fun toggleMic() = onToggleMic()
    fun speak(text: String, lang: String, manual: Boolean = false) = onSpeak(text, lang, manual)
    fun interruptNow(resumeIfHandsFree: Boolean = false) = onInterrupt(resumeIfHandsFree)
    fun notifyAfterTurnError() = onRetryListenAfterError()
}

/**
 * Full-duplex hands-free voice agent for Android using in-app SpeechRecognizer + TextToSpeech
 * with UtteranceProgressListener so speaking automatically transitions back to listening.
 */
@Composable
fun rememberHandsFreeVoiceAgent(
    language: String,
    onFinalUtterance: (String) -> Unit,
    onInterimTranscript: (String) -> Unit,
    onInterrupt: () -> Unit,
    onNotice: (String) -> Unit,
): HandsFreeVoiceAgentState {
    val context = LocalContext.current
    val mainHandler = remember { Handler(Looper.getMainLooper()) }

    val handsFreeState = remember { mutableStateOf(false) }
    val voiceEnabledState = remember { mutableStateOf(false) }
    val listeningState = remember { mutableStateOf(false) }
    val speakingState = remember { mutableStateOf(false) }

    val currentLang by rememberUpdatedState(language)
    val currentOnFinal by rememberUpdatedState(onFinalUtterance)
    val currentOnInterim by rememberUpdatedState(onInterimTranscript)
    val currentOnInterrupt by rememberUpdatedState(onInterrupt)
    val currentOnNotice by rememberUpdatedState(onNotice)

    var tts by remember { mutableStateOf<TextToSpeech?>(null) }
    var recognizer by remember { mutableStateOf<SpeechRecognizer?>(null) }
    var pendingResumeAfterPermission by remember { mutableStateOf(false) }
    var lastSpokenPartial by remember { mutableStateOf("") }
    var submittedTurn by remember { mutableStateOf(false) }
    val resumeRunnable = remember { mutableStateOf<Runnable?>(null) }

    fun cancelScheduledResume() {
        resumeRunnable.value?.let { mainHandler.removeCallbacks(it) }
        resumeRunnable.value = null
    }

    fun stopListeningOnly() {
        cancelScheduledResume()
        listeningState.value = false
        runCatching { recognizer?.cancel() }
    }

    fun stopSpeakingOnly() {
        speakingState.value = false
        runCatching { tts?.stop() }
    }

    lateinit var startListeningInternal: () -> Unit

    fun scheduleListen(delayMs: Long) {
        cancelScheduledResume()
        if (!handsFreeState.value) return
        val runnable = Runnable {
            if (handsFreeState.value) startListeningInternal()
        }
        resumeRunnable.value = runnable
        mainHandler.postDelayed(runnable, delayMs)
    }

    fun createRecognizerIfNeeded(): SpeechRecognizer? {
        if (recognizer != null) return recognizer
        if (!SpeechRecognizer.isRecognitionAvailable(context)) return null
        return runCatching {
            SpeechRecognizer.createSpeechRecognizer(context).apply {
                setRecognitionListener(object : RecognitionListener {
                    override fun onReadyForSpeech(params: Bundle?) {
                        listeningState.value = true
                    }
                    override fun onBeginningOfSpeech() {}
                    override fun onRmsChanged(rmsdB: Float) {}
                    override fun onBufferReceived(buffer: ByteArray?) {}
                    override fun onEndOfSpeech() {
                        listeningState.value = false
                    }
                    override fun onError(error: Int) {
                        listeningState.value = false
                        val noSpeech = error == SpeechRecognizer.ERROR_NO_MATCH ||
                            error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
                        if (noSpeech && handsFreeState.value && !submittedTurn) {
                            scheduleListen(260L)
                        } else if (!noSpeech && error != SpeechRecognizer.ERROR_CLIENT) {
                            handsFreeState.value = false
                            currentOnNotice("Voice input isn’t available right now — try typing instead.")
                        }
                    }
                    override fun onResults(results: Bundle?) {
                        listeningState.value = false
                        val spoken = results
                            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            ?.firstOrNull()
                            .orEmpty()
                            .trim()
                            .take(500)
                        if (spoken.isNotEmpty() && !submittedTurn) {
                            submittedTurn = true
                            lastSpokenPartial = ""
                            currentOnInterim("")
                            currentOnFinal(spoken)
                        } else if (handsFreeState.value && !submittedTurn) {
                            scheduleListen(260L)
                        }
                    }
                    override fun onPartialResults(partialResults: Bundle?) {
                        val partial = partialResults
                            ?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            ?.firstOrNull()
                            .orEmpty()
                            .trim()
                            .take(500)
                        if (partial.isNotEmpty()) {
                            lastSpokenPartial = partial
                            currentOnInterim(partial)
                        }
                    }
                    override fun onEvent(eventType: Int, params: Bundle?) {}
                })
            }
        }.getOrNull()?.also { recognizer = it }
    }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            if (pendingResumeAfterPermission) {
                pendingResumeAfterPermission = false
                startListeningInternal()
            }
        } else {
            pendingResumeAfterPermission = false
            handsFreeState.value = false
            currentOnNotice("Allow microphone access to talk hands-free with SafarSaathi.")
        }
    }

    startListeningInternal = {
        val hasPerm = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.RECORD_AUDIO,
        ) == PackageManager.PERMISSION_GRANTED
        if (!hasPerm) {
            pendingResumeAfterPermission = true
            permissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
        } else {
            stopSpeakingOnly()
            cancelScheduledResume()
            currentOnInterrupt()
            currentOnNotice("")
            submittedTurn = false
            lastSpokenPartial = ""
            val rec = createRecognizerIfNeeded()
            if (rec == null) {
                handsFreeState.value = false
                listeningState.value = false
                currentOnNotice("Voice recognition isn’t available on this device — type below instead.")
            } else {
                val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, bcp47For(currentLang))
                    putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                }
                listeningState.value = true
                runCatching { rec.startListening(intent) }
                    .onFailure {
                        listeningState.value = false
                        handsFreeState.value = false
                        currentOnNotice("Couldn’t start the microphone right now.")
                    }
            }
        }
    }

    DisposableEffect(context) {
        var engine: TextToSpeech? = null
        engine = TextToSpeech(context) { status ->
            if (status == TextToSpeech.SUCCESS) {
                engine?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) {
                        mainHandler.post { speakingState.value = true }
                    }
                    override fun onDone(utteranceId: String?) {
                        mainHandler.post {
                            speakingState.value = false
                            if (handsFreeState.value) {
                                scheduleListen(320L)
                            }
                        }
                    }
                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String?) {
                        mainHandler.post {
                            speakingState.value = false
                            if (handsFreeState.value) {
                                scheduleListen(320L)
                            }
                        }
                    }
                    override fun onError(utteranceId: String?, errorCode: Int) {
                        mainHandler.post {
                            speakingState.value = false
                            if (handsFreeState.value) {
                                scheduleListen(320L)
                            }
                        }
                    }
                })
                tts = engine
            }
        }
        onDispose {
            handsFreeState.value = false
            cancelScheduledResume()
            runCatching { recognizer?.destroy() }
            recognizer = null
            runCatching {
                engine.stop()
                engine.shutdown()
            }
        }
    }

    return remember {
        HandsFreeVoiceAgentState(
            handsFree = handsFreeState,
            voiceEnabled = voiceEnabledState,
            listening = listeningState,
            isSpeaking = speakingState,
            onToggleHandsFree = {
                if (handsFreeState.value) {
                    handsFreeState.value = false
                    stopSpeakingOnly()
                    stopListeningOnly()
                    currentOnInterrupt()
                } else {
                    handsFreeState.value = true
                    voiceEnabledState.value = true
                    startListeningInternal()
                }
            },
            onToggleVoiceReplies = {
                val next = !voiceEnabledState.value
                voiceEnabledState.value = next
                if (!next) {
                    stopSpeakingOnly()
                    if (handsFreeState.value) {
                        handsFreeState.value = false
                        stopListeningOnly()
                    }
                }
            },
            onToggleMic = {
                if (listeningState.value) {
                    val partial = lastSpokenPartial.trim()
                    stopListeningOnly()
                    if (partial.isNotEmpty() && !submittedTurn) {
                        submittedTurn = true
                        lastSpokenPartial = ""
                        currentOnInterim("")
                        currentOnFinal(partial)
                    }
                } else {
                    startListeningInternal()
                }
            },
            onSpeak = { text, lang, manual ->
                if (manual || voiceEnabledState.value || handsFreeState.value) {
                    val engine = tts
                    if (engine != null) {
                        stopSpeakingOnly()
                        engine.language = localeFor(lang)
                        speakingState.value = true
                        engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, newId())
                    } else if (manual) {
                        currentOnNotice("Reading aloud isn’t available on this device.")
                    }
                }
            },
            onInterrupt = { resumeIfHandsFree ->
                stopSpeakingOnly()
                stopListeningOnly()
                currentOnInterrupt()
                if (resumeIfHandsFree && handsFreeState.value) {
                    scheduleListen(180L)
                }
            },
            onRetryListenAfterError = {
                if (handsFreeState.value) scheduleListen(600L)
            },
        )
    }
}
