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
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.widget.Toast
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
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
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.temporal.ChronoUnit

private fun Context.tell(text: String) = Toast.makeText(this, text, Toast.LENGTH_SHORT).show()

private fun Context.shareNote(text: String, version: Version? = null) {
    val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, AndroidIntegrations.withReferral(text, version = version))
    }
    try {
        startActivity(Intent.createChooser(send, "Share with family"))
    } catch (_: ActivityNotFoundException) {
        tell("No sharing app found")
    }
}

private fun Version.summaryText(draft: Boolean): String = buildString {
    val p = trip.plan
    appendLine("Jaau Kya? · ${trip.title} (${if (draft) "draft" else "v$number"})")
    appendLine("${trip.origin} → ${trip.destination} · ${trip.dates}")
    if (note.isNotBlank()) appendLine(note)
    appendLine("\nGroup: ${trip.people.joinToString { it.name }}")
    appendLine("Stay: ${p.stay.ifBlank { "TBD" }} · Return: ${p.bus} ${p.departure}")
    if (p.backup.isNotBlank()) appendLine("Backup: ${p.backup}")
    if (costs && trip.cost.shares.isNotEmpty() && trip.cost.total > 0) {
        appendLine("Estimate: ${money(trip.cost.shares.min())} each")
    }
    if (promise.isNotBlank()) appendLine("Updates: $promise")
}

@Composable
fun Family(
    t: Trip,
    aws: AwsGatewayClient,
    openFirstDeckOnStart: Boolean = false,
    circle: List<CircleContact> = emptyList(),
    onReload: (Trip) -> Unit = {},
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var editing by rememberSaveable(t.id) { mutableStateOf(false) }
    var preview by remember(t.id) {
        mutableStateOf(if (openFirstDeckOnStart) t.publish("Family", "", false, false, "").versions.last() else null)
    }
    var selected by remember(t.id) { mutableStateOf<FamilyReview?>(null) }
    var forwarding by remember(t.id) { mutableStateOf<Pair<Int, Feedback>?>(null) }
    var sending by remember(t.id) { mutableStateOf(false) }
    var sentUpdates by remember(t.id) { mutableStateOf(emptyList<String>()) }
    var checkIn by rememberSaveable(t.id) { mutableStateOf(false) }
    var restricted by remember(t.id) { mutableStateOf(false) }
    var versions by remember(t.id) { mutableStateOf(emptyList<Version>()) }
    var revoking by remember(t.id) { mutableStateOf<Version?>(null) }
    var busy by remember(t.id) { mutableStateOf(false) }
    var notice by remember(t.id) { mutableStateOf("") }
    val contacts = circle.filter { it.status == "active" && !it.contactSub.isNullOrBlank() }

    suspend fun refresh() {
        busy = true
        notice = ""
        aws.fetchFamilyVersions(t.id)
            .onSuccess { versions = it.sortedByDescending { v -> v.number } }
            .onFailure {
                if (it is ConsumerApiException && it.statusCode == 403) restricted = true
                else notice = it.message ?: "Couldn’t load history."
            }
        if (!restricted && !sending) aws.familyUpdates(t.id).onSuccess { updates ->
            if (!sending) sentUpdates = updates.take(3).map { "${it.message} · ${localTime(it.createdAt)}" }
        }
        busy = false
    }
    LaunchedEffect(t.id) {
        if (t.revision > 0 && aws.isConfigured) refresh()
    }

    EmergencyCard(t)
    if (restricted) {
        Text("The organiser manages family sharing for this trip.")
        return
    }

    // Hero Show My Family Card
    Panel(containerColor = JaauKyaColors.PastelSky) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(14.dp)) {
            FamilyDestinationArt(t, Modifier.size(84.dp))
            Column(Modifier.weight(1f)) {
                Text("Show my family", fontWeight = FontWeight.ExtraBold, fontSize = 20.sp, color = JaauKyaColors.Charcoal)
                Text(
                    "${t.people.size} going · ${t.open.count { it.visible }} open checks",
                    fontSize = 13.sp,
                    color = JaauKyaColors.Muted,
                )
            }
        }
        Spacer(Modifier.height(14.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            CoralPillButton(
                text = "Preview draft",
                onClick = { preview = t.publish("Family", "", false, false, "").versions.last() },
                modifier = Modifier.weight(1f),
            )
            CoralPillButton(
                text = "Share…",
                onClick = { editing = true },
                soft = true,
            )
        }
    }

    Row(verticalAlignment = Alignment.CenterVertically) {
        Text("Shared plans", Modifier.weight(1f), fontWeight = FontWeight.Bold)
        TextButton(enabled = !busy, onClick = { scope.launch { refresh() } }) { Text("Refresh feedback") }
    }
    if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
    if (notice.isNotBlank()) Text(notice)
    else if (!busy && versions.isEmpty()) Text("No plans shared yet.", color = JaauKyaColors.Muted)

    revoking?.let { deck ->
        AlertDialog(
            onDismissRequest = { revoking = null },
            title = { Text("Revoke v${deck.number} for ${deck.recipient}?") },
            text = { Text("They’ll lose access to this version in the app. Copies shared elsewhere will remain.") },
            dismissButton = { TextButton({ revoking = null }) { Text("Cancel") } },
            confirmButton = {
                TextButton(enabled = !busy, onClick = {
                    revoking = null
                    busy = true
                    scope.launch {
                        aws.revokeFamilyVersion(t.id, deck.number)
                            .onSuccess {
                                versions = versions.map { if (it.number == deck.number) it.copy(revoked = true) else it }
                                notice = "Revoked v${deck.number}."
                            }
                            .onFailure { notice = it.message ?: "Couldn’t revoke access." }
                        busy = false
                    }
                }) { Text("Revoke") }
            },
        )
    }

    versions.forEach { version ->
        Panel() {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        Text("For ${version.recipient}", fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                        StatusPill(
                            text = "v${version.number}",
                            backgroundColor = JaauKyaColors.PastelCream,
                            contentColor = JaauKyaColors.CoralDeep,
                        )
                    }
                    Text(version.date, color = JaauKyaColors.Muted, fontSize = 12.sp)
                }
                if (version.revoked) Text("Revoked")
                else TextButton(enabled = !busy, onClick = {
                    busy = true
                    scope.launch {
                        aws.fetchFamilyVersion(t.id, version.number)
                            .onSuccess { review ->
                                versions = versions.map { if (it.number == version.number) review.version else it }
                                if (!review.version.revoked) selected = review
                            }
                            .onFailure { notice = it.message ?: "Couldn’t open this deck." }
                        busy = false
                    }
                }) { Text("View plan") }
            }
            if (!version.revoked) {
                TextButton(enabled = !busy, onClick = { revoking = version }) { Text("Stop sharing") }
            }
            version.feedback.forEach { response ->
                HorizontalDivider(Modifier.padding(vertical = 10.dp), color = JaauKyaColors.Divider)
                Text(listOfNotNull(response.authorName, response.action, response.item).joinToString(" · "), color = JaauKyaColors.Coral, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                Text(response.text, color = JaauKyaColors.Charcoal, fontSize = 14.sp)
                if (t.tasks.any { it.id == "family-${version.number}-${response.id}" }) {
                    Text("Added to checklist", color = JaauKyaColors.StatusGreen)
                } else if (!version.revoked && response.id != null && response.action in listOf("Ask", "Change")) {
                    TextButton(enabled = !busy, onClick = { forwarding = version.number to response }) {
                        Text("+ Add to checklist", color = JaauKyaColors.Coral, fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }

    // Quick Updates + Optional Reminder
    Panel(containerColor = JaauKyaColors.PastelMint) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) {
                Text("Quick update", fontWeight = FontWeight.ExtraBold, fontSize = 17.sp, color = JaauKyaColors.Charcoal)
                Text("Send a calm check-in home", fontSize = 12.sp, color = JaauKyaColors.Muted)
            }
            CoralPillButton(
                text = "Send",
                leadingIcon = Icons.AutoMirrored.Rounded.Send,
                onClick = { if (!busy) checkIn = true },
            )
        }
        if (sentUpdates.isNotEmpty()) {
            Spacer(Modifier.height(10.dp))
            sentUpdates.take(3).forEach { line ->
                Row(
                    modifier = Modifier.padding(top = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(line, Modifier.weight(1f), color = JaauKyaColors.Charcoal, fontSize = 13.sp)
                    IconButton({ context.shareNote(line) }) {
                        Icon(Icons.Rounded.Share, "Share update", tint = JaauKyaColors.Coral, modifier = Modifier.size(18.dp))
                    }
                }
            }
        }
    }

    // Dialog: Create Family Deck Version
    if (editing) {
        var contactId by rememberSaveable { mutableStateOf<String?>(null) }
        val contact = contacts.find { it.connectionId == contactId }
        var note by rememberSaveable { mutableStateOf("") }
        var promise by rememberSaveable { mutableStateOf("") }
        var names by rememberSaveable { mutableStateOf(false) }
        var costs by rememberSaveable { mutableStateOf(false) }
        var error by remember { mutableStateOf("") }
        var publishing by remember { mutableStateOf(false) }
        val revision = rememberSaveable(t.id) { t.revision }
        Editor("Share with family", { if (!publishing) editing = false }, {
            when {
                busy || publishing -> Unit
                contact == null -> error = "Choose a linked contact first."
                revision != t.revision -> error = "Plan changed. Close and review it before publishing."
                else -> {
                    publishing = true
                    busy = true
                    scope.launch {
                        aws.publishFamilyVersion(t, contact, note, promise, names, costs)
                            .onSuccess { deck ->
                                versions = listOf(deck) + versions.filterNot { it.number == deck.number }
                                editing = false
                                notice = "Published v${deck.number} for ${deck.recipient}."
                            }
                            .onFailure { err ->
                                if ((err as? ConsumerApiException)?.statusCode == 409) {
                                    editing = false
                                    refresh()
                                    aws.fetchTrip(t.id)
                                        .onSuccess {
                                            onReload(it)
                                            notice = "Not published. Review the refreshed plan before sharing again."
                                        }
                                        .onFailure { notice = "Not published. Reopen the latest trip before sharing." }
                                } else error = err.message ?: "Couldn’t publish."
                            }
                        publishing = false
                        busy = false
                    }
                }
            }
        }, confirmLabel = if (publishing) "Sharing…" else "Share") {
            if (contacts.isEmpty()) Text("Connect in Profile → My Circle, then choose a reviewer.")
            contacts.forEach { person ->
                FilterChip(
                    selected = person == contact,
                    onClick = { if (!publishing) contactId = person.connectionId },
                    label = { Text(listOfNotNull(person.displayName, person.email).joinToString(" · ")) },
                )
            }
            FamilyField("Personal note", note) { note = it.take(400) }
            FamilyField("Any check-in plans? (optional)", promise) { promise = it.take(200) }
            FamilyToggle("Include consented names", names) { names = it }
            FamilyToggle("Include quotes & answers", costs) { costs = it }
            Text("Reviewers can see past and new check-ins and any locations shared with the trip.")
            TextButton(enabled = !publishing, onClick = {
                preview = t.publish(contact?.displayName ?: "Family", note.trim(), names, costs, promise.trim()).versions.last()
            }) { Text("Preview draft") }
            if (error.isNotBlank()) Text(error, color = JaauKyaColors.CoralDeep)
        }
    }

    // Dialog: Quick Update + Optional Away Reminder
    if (checkIn) {
        val presets = listOf("We’ve departed", "We’ve arrived", "Checked into hotel", "Away — back in 2h")
        var value by rememberSaveable { mutableStateOf(presets.first()) }
        var scheduleReminder by rememberSaveable { mutableStateOf(false) }
        Editor("Quick update", { if (!sending) checkIn = false }, {
            if (sending) return@Editor
            if (value.isBlank()) {
                context.tell("Write an update")
            } else {
                val message = value.trim()
                val nextIso = if (scheduleReminder) Instant.now().plus(2, ChronoUnit.HOURS).toString() else null
                val kind = when (message) {
                    presets[0] -> "departed"
                    presets[1] -> "arrived"
                    presets[2] -> "hotel_checkin"
                    presets[3] -> "away"
                    else -> "custom"
                }
                sending = true
                scope.launch {
                    aws.postQuickUpdate(t.id, message, kind, nextIso)
                        .onSuccess { scheduled ->
                            sentUpdates = listOf("$message · ${now()}") + sentUpdates
                            checkIn = false
                            context.tell(when {
                                !scheduled -> "Check-in saved. Reminder unavailable."
                                nextIso != null -> "Check-in saved. Reminder scheduled."
                                else -> "Check-in saved."
                            })
                        }
                        .onFailure { context.tell(it.message ?: "Couldn’t send update.") }
                    sending = false
                }
            }
        }, confirmLabel = if (sending) "Sending…" else "Send") {
            Text("Trip members and active family reviewers can see check-ins.")
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                presets.forEach { preset ->
                    DarkFilterPill(
                        label = preset,
                        selected = value == preset,
                        onClick = {
                            value = preset
                            scheduleReminder = preset.startsWith("Away")
                        },
                    )
                }
            }
            FamilyField("Message", value) { if (!sending) value = it.take(300) }
            FamilyToggle("Schedule a check-in reminder in 2 hrs", scheduleReminder) { if (!sending) scheduleReminder = it }
        }
    }

    // Dialog: Forward Feedback to Checklist
    forwarding?.let { (number, response) ->
        var question by rememberSaveable { mutableStateOf(response.text) }
        var item by rememberSaveable { mutableStateOf(response.item) }
        fun accept(apply: Boolean) {
            if (question.isBlank()) context.tell("Enter a value first")
            else if (question.trim().length > 240) context.tell("Keep this under 240 characters.")
            else if (!busy && response.id != null) {
                busy = true
                scope.launch {
                    aws.acceptFamilyRequest(t, number, response.id, question.trim(), item, apply)
                        .onSuccess {
                            onReload(it)
                            forwarding = null
                            context.tell(if (apply) "Updated the draft plan" else "Added to checklist")
                        }
                        .onFailure { context.tell(it.message ?: "Couldn’t apply this request.") }
                    busy = false
                }
            }
        }
        val supportedFields = listOf("trip name", "destination", "origin", "dates", "date", "stay", "hotel",
            "return departure", "return time", "departure", "return transport", "return service",
            "backup plan", "backup", "backup route")
        Editor("Review request", { forwarding = null }, { accept(false) }, confirmLabel = "Add check") {
            if (response.action == "Change" && response.item.lowercase().replace('_', ' ').replace('-', ' ') in supportedFields) {
                TextButton(enabled = !busy, onClick = { accept(true) }) { Text("Apply to draft") }
            }
            FamilyField("Check or new value", question) { question = it }
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                items.forEach { option ->
                    DarkFilterPill(option, option == item, { item = option })
                }
            }
        }
    }

    // Full-screen Swipeable Family Deck Dialog
    val review = preview?.let { FamilyReview(it) } ?: selected
    if (review != null) {
        FamilySwipeDeckDialog(
            review = review,
            aws = aws,
            draft = preview != null,
            onClose = { preview = null; selected = null },
            reviewer = false,
        )
    }
}

@Composable
private fun FamilyDestinationArt(trip: Trip, modifier: Modifier = Modifier) {
    val context = LocalContext.current
    val region = remember(context, trip.regionCode) {
        trip.regionCode?.let { SeedRepository.getRegionByCode(context, it) }
    }
    if (region == null) {
        ArchedArt(art(trip.art), trip.destination, modifier, borderWidth = 3.dp)
    } else {
        RegionVectorArt(region, modifier, borderWidth = 3.dp)
    }
}

@Composable
private fun FamilyField(label: String, value: String, change: (String) -> Unit) {
    OutlinedTextField(
        value = value,
        onValueChange = change,
        modifier = Modifier.fillMaxWidth(),
        label = { Text(label) },
        shape = RoundedCornerShape(16.dp),
    )
}

@Composable
private fun FamilyToggle(label: String, checked: Boolean, change: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f), fontSize = 13.sp, color = JaauKyaColors.Charcoal)
        Switch(checked, change)
    }
}

/**
 * Modern card-based Parent Review Dialog with deterministic Trip Highlights,
 * Plan, Budget & Checks, Check-ins, and Safar Saathi Q&A (replaces the old 7-step pager).
 */
@Composable
internal fun FamilySwipeDeckDialog(
    review: FamilyReview,
    aws: AwsGatewayClient,
    onClose: () -> Unit,
    draft: Boolean = false,
    reviewer: Boolean = true,
) {
    val context = LocalContext.current
    val version = review.version
    val trip = version.trip
    val plan = trip.plan
    val cost = trip.cost
    val brief = remember(trip, version.costs, review.diffSincePrevious) {
        buildTripReviewBrief(trip, includeCosts = version.costs, diffSincePrevious = review.diffSincePrevious)
    }

    val tabs = remember(draft, version.revoked, version.costs, reviewer) {
        buildList {
            add("Summary")
            add("Plan")
            add(if (version.costs) "Budget & Checks" else "Checks")
            if (!draft && !version.revoked) add("Check-ins")
            if (!draft && !version.revoked) add(if (reviewer) "Ask & Feedback" else "Ask Saathi")
        }
    }
    var selectedTab by rememberSaveable(trip.id, version.number) { mutableStateOf("Summary") }
    var feedbackOpen by rememberSaveable(trip.id, version.number) { mutableStateOf(false) }
    var askText by remember(trip.id, version.number) { mutableStateOf("") }
    var queuedSaathiPrompt by remember(trip.id, version.number) { mutableStateOf<String?>(null) }

    fun jumpToSaathi(prompt: String) {
        val askTab = tabs.lastOrNull { it.startsWith("Ask") } ?: return
        feedbackOpen = false
        queuedSaathiPrompt = prompt
        selectedTab = askTab
    }

    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(JaauKyaColors.Canvas)
                .safeDrawingPadding(),
        ) {
            // Top Header
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                CircleIconButton(Icons.Rounded.Close, "Close review", onClose)
                Column(Modifier.weight(1f)) {
                    Text(
                        text = if (draft) "Private draft" else "For ${version.recipient} · v${version.number}",
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 16.sp,
                        color = JaauKyaColors.Charcoal,
                    )
                    Text("${trip.title} · ${trip.dates}", fontSize = 12.sp, color = JaauKyaColors.Muted)
                }
                CircleIconButton(
                    icon = Icons.Rounded.Share,
                    contentDescription = "Share summary",
                    onClick = { context.shareNote(version.summaryText(draft), version.takeUnless { draft }) },
                    iconTint = JaauKyaColors.Coral,
                )
            }

            // Clean Section Tabs
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 18.dp, vertical = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                tabs.forEach { label ->
                    DarkFilterPill(
                        label = label,
                        selected = selectedTab == label,
                        onClick = { selectedTab = label },
                    )
                }
            }

            // Scrollable Card Body
            Column(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 18.dp, vertical = 12.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                when (selectedTab) {
                    "Summary" -> {
                        // Trip Highlights & Readiness Card
                        Panel(containerColor = JaauKyaColors.SurfaceWhite, cornerRadius = 26.dp, padding = 18.dp) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.Top,
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Column(Modifier.weight(1f)) {
                                    StatusPill("Trip Highlights", JaauKyaColors.PastelCream, JaauKyaColors.CoralDeep)
                                    Spacer(Modifier.height(8.dp))
                                    Text(trip.title, fontSize = 22.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                                    Text("${trip.origin} → ${trip.destination} · ${trip.dates}", fontSize = 12.sp, color = JaauKyaColors.Muted)
                                    Spacer(Modifier.height(6.dp))
                                    Text(brief.headline, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = JaauKyaColors.Charcoal)
                                }
                                Spacer(Modifier.width(10.dp))
                                Column(horizontalAlignment = Alignment.End) {
                                    StatusPill(
                                        text = brief.readinessLabel,
                                        backgroundColor = if (brief.readinessScore >= 80) JaauKyaColors.PastelMint else JaauKyaColors.PastelCream,
                                        contentColor = if (brief.readinessScore >= 80) JaauKyaColors.StatusGreen else JaauKyaColors.CoralDeep,
                                    )
                                    Spacer(Modifier.height(4.dp))
                                    Text("${brief.readinessScore}% complete", fontSize = 11.sp, color = JaauKyaColors.Muted)
                                }
                            }
                            Spacer(Modifier.height(10.dp))
                            LinearProgressIndicator(
                                progress = { brief.readinessScore / 100f },
                                modifier = Modifier.fillMaxWidth().height(6.dp).clip(CircleShape),
                                color = if (brief.readinessScore >= 80) JaauKyaColors.StatusGreen else JaauKyaColors.Coral,
                                trackColor = JaauKyaColors.Canvas,
                            )

                            if (brief.attentionItems.isNotEmpty()) {
                                Spacer(Modifier.height(12.dp))
                                Text("Worth checking", fontSize = 11.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.CoralDeep)
                                Spacer(Modifier.height(6.dp))
                                brief.attentionItems.forEach { item ->
                                    Surface(
                                        onClick = { if (!draft && !version.revoked) jumpToSaathi(item.prompt) },
                                        shape = RoundedCornerShape(14.dp),
                                        color = JaauKyaColors.PastelCream,
                                        modifier = Modifier.fillMaxWidth().padding(vertical = 3.dp),
                                    ) {
                                        Row(
                                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                        ) {
                                            Text(item.label, modifier = Modifier.weight(1f), fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = JaauKyaColors.Charcoal)
                                            if (!draft && !version.revoked) {
                                                Spacer(Modifier.width(8.dp))
                                                Text("Ask →", fontSize = 11.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.CoralDeep)
                                            }
                                        }
                                    }
                                }
                            }

                            val previous = review.previousVersionNumber
                            val diff = review.diffSincePrevious
                            if (previous != null && diff != null && (diff.changed.isNotEmpty() || diff.again.isNotEmpty())) {
                                Spacer(Modifier.height(10.dp))
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(16.dp))
                                        .background(JaauKyaColors.Canvas)
                                        .padding(12.dp),
                                    verticalArrangement = Arrangement.spacedBy(3.dp),
                                ) {
                                    Text("Changed since v$previous", fontWeight = FontWeight.ExtraBold, fontSize = 12.sp, color = JaauKyaColors.CoralDeep)
                                    diff.changed.take(3).forEach { Text("• $it", fontSize = 12.sp, color = JaauKyaColors.Charcoal) }
                                    diff.again.forEach { Text("↻ Check again: $it", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.StatusAmber) }
                                }
                            }
                        }

                        // Highlight Cards
                        brief.highlights.forEach { card ->
                            Panel(containerColor = JaauKyaColors.SurfaceWhite, cornerRadius = 22.dp, padding = 16.dp) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Text(card.label, fontSize = 12.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Muted)
                                    card.badge?.let { badge ->
                                        StatusPill(
                                            text = badge,
                                            backgroundColor = when (card.tone) {
                                                HighlightTone.GOOD -> JaauKyaColors.PastelMint
                                                HighlightTone.ATTENTION -> JaauKyaColors.PastelCream
                                                HighlightTone.NEUTRAL -> JaauKyaColors.Canvas
                                            },
                                            contentColor = when (card.tone) {
                                                HighlightTone.GOOD -> JaauKyaColors.StatusGreen
                                                HighlightTone.ATTENTION -> JaauKyaColors.CoralDeep
                                                HighlightTone.NEUTRAL -> JaauKyaColors.Charcoal
                                            },
                                        )
                                    }
                                }
                                Spacer(Modifier.height(6.dp))
                                Text(card.value, fontSize = 17.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                                Text(card.detail, fontSize = 12.sp, color = JaauKyaColors.Muted)
                                if (!draft && !version.revoked) {
                                    Spacer(Modifier.height(6.dp))
                                    Text(
                                        text = "Ask Safar Saathi →",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.ExtraBold,
                                        color = JaauKyaColors.Coral,
                                        modifier = Modifier.clickable { jumpToSaathi(card.prompt) },
                                    )
                                }
                            }
                        }

                        // Note & Check-in Promise + Group
                        if (version.note.isNotBlank() || version.promise.isNotBlank()) {
                            Panel(containerColor = JaauKyaColors.SurfaceWhite, cornerRadius = 22.dp, padding = 16.dp) {
                                if (version.note.isNotBlank()) {
                                    Text("Note from the group", fontSize = 11.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.CoralDeep)
                                    Spacer(Modifier.height(4.dp))
                                    Text(version.note, fontSize = 14.sp, fontWeight = FontWeight.Medium, color = JaauKyaColors.Charcoal)
                                }
                                if (version.promise.isNotBlank()) {
                                    Spacer(Modifier.height(10.dp))
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(14.dp))
                                            .background(JaauKyaColors.PastelMint)
                                            .padding(12.dp),
                                    ) {
                                        Text("Check-in promise: ${version.promise}", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = JaauKyaColors.Charcoal)
                                    }
                                }
                            }
                        }

                        if (trip.people.isNotEmpty()) {
                            Panel(containerColor = JaauKyaColors.SurfaceWhite, cornerRadius = 22.dp, padding = 16.dp) {
                                Text("Who’s going (${trip.people.size})", fontSize = 12.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Muted)
                                Spacer(Modifier.height(8.dp))
                                Row(
                                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    trip.people.forEach { member ->
                                        StatusPill(member.name, JaauKyaColors.PastelSky, JaauKyaColors.Charcoal)
                                    }
                                }
                            }
                        }
                    }

                    "Plan" -> {
                        Panel(containerColor = JaauKyaColors.SurfaceWhite, cornerRadius = 26.dp, padding = 18.dp) {
                            StatusPill("Itinerary & backup", JaauKyaColors.PastelSky, JaauKyaColors.Charcoal)
                            Spacer(Modifier.height(12.dp))
                            Text(
                                plan.stay.ifBlank { plan.itinerary.firstOrNull { it.category == "stay" }?.title ?: "Stay undecided" },
                                fontSize = 20.sp,
                                fontWeight = FontWeight.ExtraBold,
                                color = JaauKyaColors.Charcoal,
                            )
                            Text(
                                listOf(plan.bus, plan.departure).filter { it.isNotBlank() }.joinToString(" · ").ifBlank { "Return undecided" },
                                fontSize = 13.sp,
                                color = JaauKyaColors.Muted,
                            )
                            Spacer(Modifier.height(14.dp))
                            if (plan.itinerary.isEmpty()) {
                                Text("No day-by-day stops added yet.", fontSize = 13.sp, color = JaauKyaColors.Muted)
                            } else {
                                plan.itinerary.forEach { stop ->
                                    Row(Modifier.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                                        Text("D${stop.day} · ${stop.time}", Modifier.width(74.dp), fontSize = 12.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Muted)
                                        Box(Modifier.padding(end = 10.dp).size(8.dp).background(JaauKyaColors.Coral, CircleShape))
                                        Text(stop.title, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = JaauKyaColors.Charcoal)
                                    }
                                }
                            }
                            if (plan.backup.isNotBlank() || plan.backupStay.isNotBlank() || plan.backupRoute.isNotBlank()) {
                                Spacer(Modifier.height(14.dp))
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(16.dp))
                                        .background(JaauKyaColors.PastelMint)
                                        .padding(14.dp),
                                    verticalArrangement = Arrangement.spacedBy(4.dp),
                                ) {
                                    Text("Prepared Plan B", fontWeight = FontWeight.ExtraBold, fontSize = 12.sp, color = JaauKyaColors.StatusGreen)
                                    if (plan.backup.isNotBlank()) Text("Indoor backup: ${plan.backup}", fontSize = 12.sp, color = JaauKyaColors.Charcoal)
                                    if (plan.backupStay.isNotBlank()) Text("Backup stay: ${plan.backupStay}", fontSize = 12.sp, color = JaauKyaColors.Charcoal)
                                    if (plan.backupRoute.isNotBlank()) Text("Backup route: ${plan.backupRoute}", fontSize = 12.sp, color = JaauKyaColors.Charcoal)
                                }
                            }
                        }
                    }

                    "Budget & Checks", "Checks" -> {
                        if (version.costs) {
                            Panel(containerColor = JaauKyaColors.SurfaceWhite, cornerRadius = 26.dp, padding = 18.dp) {
                                StatusPill("Quoted costs", JaauKyaColors.PastelCream, JaauKyaColors.CoralDeep)
                                Spacer(Modifier.height(10.dp))
                                if (cost.shares.isNotEmpty()) {
                                    Text("${money(cost.shares.min())} each", fontSize = 24.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                                    Spacer(Modifier.height(8.dp))
                                    plan.prices.forEach { pr ->
                                        Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                                            Column(Modifier.weight(1f)) {
                                                Text(pr.label, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
                                                Text(pr.unit, fontSize = 12.sp, color = JaauKyaColors.Muted)
                                            }
                                            Text(
                                                text = pr.amount?.let { money(it) } ?: "Pending",
                                                fontWeight = FontWeight.ExtraBold,
                                                color = if (pr.amount != null) JaauKyaColors.Charcoal else JaauKyaColors.StatusAmber,
                                            )
                                        }
                                        HorizontalDivider(color = JaauKyaColors.Divider)
                                    }
                                } else {
                                    Text("Quotes pending", color = JaauKyaColors.Muted)
                                }
                            }
                        }

                        Panel(containerColor = JaauKyaColors.SurfaceWhite, cornerRadius = 26.dp, padding = 18.dp) {
                            StatusPill("${brief.answeredCount} of ${brief.totalChecks} answered", JaauKyaColors.PastelMint, JaauKyaColors.StatusGreen)
                            Spacer(Modifier.height(10.dp))
                            if (!draft && trip.tasks.isNotEmpty()) Text("As shared in v${version.number}", style = MaterialTheme.typography.bodySmall)
                            if (trip.tasks.isEmpty()) Text("No checks shared in this version.", color = JaauKyaColors.Muted)
                            trip.tasks.forEach { task ->
                                val st = trip.status(task)
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(vertical = 5.dp)
                                        .clip(RoundedCornerShape(16.dp))
                                        .background(JaauKyaColors.Canvas)
                                        .padding(12.dp),
                                ) {
                                    Text(task.question, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = JaauKyaColors.Charcoal)
                                    Spacer(Modifier.height(4.dp))
                                    Text(
                                        text = task.answer?.takeUnless { st == "Check again" }?.let { "$st · ${it.text} · ${it.owner} (${it.date})" } ?: st,
                                        fontSize = 12.sp,
                                        color = if (st == "Answered") JaauKyaColors.StatusGreen else JaauKyaColors.StatusAmber,
                                    )
                                }
                            }
                        }
                    }

                    "Check-ins" -> {
                        Panel(containerColor = JaauKyaColors.SurfaceWhite, cornerRadius = 26.dp, padding = 18.dp) {
                            FamilyUpdatesPanel(aws, trip.id, selectedTab == "Check-ins", onClose)
                        }
                    }

                    else -> {
                        Panel(containerColor = JaauKyaColors.SurfaceWhite, cornerRadius = 26.dp, padding = 18.dp) {
                            if (reviewer) {
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    DarkFilterPill("Ask Safar Saathi", !feedbackOpen, { feedbackOpen = false })
                                    DarkFilterPill("Give feedback", feedbackOpen, { feedbackOpen = true })
                                }
                                Spacer(Modifier.height(10.dp))
                            }
                            if (reviewer && feedbackOpen) {
                                FamilyFeedbackForm(aws, version, askText)
                            } else {
                                key(trip.id, version.number) {
                                    ParentCompanionChat(
                                        trip = trip,
                                        versionNumber = version.number,
                                        aws = aws,
                                        quickPrompts = brief.quickPrompts,
                                        externalQuestion = queuedSaathiPrompt,
                                        onExternalQuestionHandled = { queuedSaathiPrompt = null },
                                        onQuestion = { askText = it },
                                        onSendFeedback = if (reviewer) {
                                            { fb -> aws.submitFamilyFeedback(version.trip.id, version.number, fb) }
                                        } else null,
                                    )
                                }
                            }
                        }
                    }
                }
            }

            // Minimalist Bottom Action Bar
            if (!draft && !version.revoked && reviewer) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 18.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    CoralPillButton(
                        text = "Ask Safar Saathi",
                        soft = true,
                        onClick = {
                            feedbackOpen = false
                            selectedTab = tabs.lastOrNull { it.startsWith("Ask") } ?: selectedTab
                        },
                        modifier = Modifier.weight(1f),
                    )
                    CoralPillButton(
                        text = "Approve / Feedback",
                        onClick = {
                            feedbackOpen = true
                            selectedTab = tabs.lastOrNull { it.startsWith("Ask") } ?: selectedTab
                        },
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }
    }
}

@Composable
private fun FamilyFeedbackForm(aws: AwsGatewayClient, version: Version, question: String) {
    val scope = rememberCoroutineScope()
    var message by rememberSaveable { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf("") }
    var approved by rememberSaveable(version.number) {
        mutableStateOf(version.feedback.any { it.action == "Looks good" })
    }
    fun send(action: String, text: String) {
        if (sending || text.isBlank()) return
        sending = true
        scope.launch {
            aws.submitFamilyFeedback(version.trip.id, version.number, Feedback("Plan", text, action = action))
                .onSuccess {
                    if (action == "Change") message = ""
                    if (action == "Looks good") approved = true
                    status = if (action == "Looks good") "Approved v${version.number}." else "Sent to the organiser."
                }
                .onFailure { status = it.message ?: "Couldn’t send feedback." }
            sending = false
        }
    }
    FamilyField("What should change?", message) { message = it.take(500) }
    if (question.isNotBlank()) TextButton({ message = question.take(500) }) { Text("Use my last question") }
    Button(enabled = !sending && message.isNotBlank(), onClick = { send("Change", message.trim()) }) {
        Text("Send to organiser")
    }
    HorizontalDivider(Modifier.padding(vertical = 10.dp))
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        OutlinedButton(enabled = !sending && !approved, onClick = {
            send("Looks good", "I’m comfortable with this plan.")
        }) { Text(if (approved) "Approved v${version.number}" else "Approve v${version.number}") }
        TextButton(enabled = !sending, onClick = {
            send("Let’s talk", "Can we talk through the plan together?")
        }) { Text("Let’s talk") }
    }
    if (status.isNotEmpty()) Text(status)
}

private fun localTime(iso: String) = runCatching {
    java.time.format.DateTimeFormatter.ofPattern("d MMM · h:mm a").withZone(java.time.ZoneId.systemDefault()).format(Instant.parse(iso))
}.getOrDefault(iso)

@Composable
private fun FamilyUpdatesPanel(aws: AwsGatewayClient, tripId: String, active: Boolean, close: () -> Unit) {
    val focused = androidx.compose.ui.platform.LocalWindowInfo.current.isWindowFocused
    var entries by remember(tripId) { mutableStateOf<List<com.jaaukya.app.data.network.FamilyUpdate>?>(null) }
    var retry by remember { mutableIntStateOf(0) }
    var failed by remember { mutableStateOf(false) }
    val context = LocalContext.current
    LaunchedEffect(tripId,active,focused,retry) {
        if (!active || !focused) return@LaunchedEffect
        while (true) {
            aws.familyUpdates(tripId).onSuccess { entries = it; failed = false }.onFailure {
                entries = null
                failed = true
                if ((it as? ConsumerApiException)?.statusCode in listOf(403,404)) {
                    context.tell("This trip is no longer shared.")
                    close()
                    return@LaunchedEffect
                }
            }
            kotlinx.coroutines.delay(30000)
        }
    }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text("Recent check-ins", Modifier.weight(1f), fontWeight = FontWeight.Bold)
        TextButton(onClick = { retry++ }) { Text("Refresh") }
    }
    when {
        failed -> Text("Couldn’t refresh check-ins. Try again.")
        entries == null -> LinearProgressIndicator()
        entries.isNullOrEmpty() -> Text("No check-ins yet.")
        else -> entries.orEmpty().forEach { entry ->
            Text(entry.message, fontWeight = FontWeight.SemiBold)
            entry.mediaId?.takeIf { it.isNotBlank() }?.let { mediaId ->
                var resolvedUrl by remember(mediaId) { mutableStateOf<String?>(null) }
                LaunchedEffect(mediaId) {
                    aws.socialMediaUrl(mediaId).onSuccess { resolvedUrl = it.url }
                }
                resolvedUrl?.let { url ->
                    Spacer(Modifier.height(6.dp))
                    GalleryPhoto(
                        url,
                        entry.message,
                        Modifier.fillMaxWidth().height(180.dp).clip(RoundedCornerShape(16.dp)),
                    )
                    Spacer(Modifier.height(4.dp))
                }
            }
            Text(localTime(entry.createdAt), style = MaterialTheme.typography.bodySmall)
            entry.nextUpdateAtIso?.let { Text("Planned check-in · ${localTime(it)}", style = MaterialTheme.typography.bodySmall) }
            HorizontalDivider(Modifier.padding(vertical = 10.dp))
        }
    }
}
