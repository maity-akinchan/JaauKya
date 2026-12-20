package com.jaaukya.app

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.speech.RecognizerIntent
import android.widget.Toast
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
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
import com.jaaukya.app.network.AwsGatewayClient
import com.jaaukya.app.ui.*
import com.jaaukya.app.network.ConsumerApiException
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.temporal.ChronoUnit

private fun Context.tell(text: String) = Toast.makeText(this, text, Toast.LENGTH_SHORT).show()

private fun Context.shareNote(text: String) {
    val send = Intent(Intent.ACTION_SEND).apply {
        type = "text/plain"
        putExtra(Intent.EXTRA_TEXT, text)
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
    update: (Trip) -> Unit,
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
    var forwarding by remember(t.id) { mutableStateOf<Feedback?>(null) }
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
        busy = false
    }
    LaunchedEffect(t.id) {
        if (t.revision > 0 && aws.isConfigured) refresh()
    }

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
                if (response.action == "Ask" || response.action == "Change") {
                    TextButton({ forwarding = response }) {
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
                onClick = { checkIn = true },
            )
        }
        if (t.checkIns.isNotEmpty()) {
            Spacer(Modifier.height(10.dp))
            t.checkIns.asReversed().take(3).forEach { line ->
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
            if (contacts.isEmpty()) Text("Add a registered family member by email in Profile → Family & Friends to publish.")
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
        Editor("Quick update", { checkIn = false }, {
            if (value.isBlank()) {
                context.tell("Write an update")
            } else {
                val message = "${value.trim()} · ${now()}"
                update(t.copy(checkIns = t.checkIns + message))
                val nextIso = if (scheduleReminder) Instant.now().plus(2, ChronoUnit.HOURS).toString() else null
                scope.launch {
                    aws.postQuickUpdate(t.id, value.trim(), if (scheduleReminder) "away" else "custom", nextIso)
                        .onSuccess {
                            update(t.copy(checkIns = t.checkIns + message))
                            if (scheduleReminder) {
                                AndroidIntegrations.postCheckInNotification(
                                    context = context,
                                    title = "Check-in reminder set",
                                    body = "Remember to send an update home about ${t.title} in 2 hours.",
                                )
                            }
                            checkIn = false
                            context.shareNote(message)
                        }
                        .onFailure { err ->
                            context.tell(err.message ?: "Couldn't send update right now, try again later")
                        }
                }
            }
        }, confirmLabel = "Send") {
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
            FamilyField("Message", value) { value = it }
            FamilyToggle("Remind me in 2 hrs", scheduleReminder) { scheduleReminder = it }
        }
    }

    // Dialog: Forward Feedback to Checklist
    forwarding?.let { response ->
        var question by rememberSaveable { mutableStateOf(response.text) }
        var item by rememberSaveable { mutableStateOf(response.item) }
        Editor("Add to checklist", { forwarding = null }, {
            if (question.isBlank()) context.tell("Write a question")
            else {
                update(t.copy(tasks = t.tasks + Task(question.trim(), item, visible = true)))
                forwarding = null
                context.tell("Added to checklist")
            }
        }) {
            FamilyField("Question for group", question) { question = it }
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
            onCreateCheck = { q, cat ->
                update(t.copy(tasks = t.tasks + Task(q, cat, visible = true)))
            },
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
 * Swipeable 6-slide HorizontalPager Family Presentation Deck + "Mum Asked" Multilingual Q&A.
 */
@Composable
internal fun FamilySwipeDeckDialog(
    review: FamilyReview,
    aws: AwsGatewayClient,
    onClose: () -> Unit,
    draft: Boolean = false,
    onCreateCheck: ((String, String) -> Unit)? = null,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val version = review.version
    val slideLabels = buildList {
        addAll(listOf("Why", "Group", "Plan", "Quotes", "Checks"))
        if (!draft) add(if (onCreateCheck == null) "Ask & give feedback" else "Ask")
    }
    val pagerState = rememberPagerState(pageCount = { slideLabels.size })

    val trip = version.trip
    val plan = trip.plan
    val cost = trip.cost
    val answered = trip.tasks.count { trip.status(it) == "Answered" }

    // Mum Asked voice & grounded Q&A state
    var lang by rememberSaveable { mutableStateOf("hi-IN") }
    var askText by rememberSaveable { mutableStateOf("") }
    var analysis by remember { mutableStateOf<ConcernAnalysis?>(null) }
    var asking by remember { mutableStateOf(false) }

    val voiceLauncher = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.let { spoken ->
                askText = spoken
            }
        }
    }

    Dialog(onDismissRequest = onClose, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .background(JaauKyaColors.Canvas)
                .safeDrawingPadding(),
        ) {
            // Top Deck Header
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                CircleIconButton(Icons.Rounded.Close, "Close deck", onClose)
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
                    contentDescription = "Share deck",
                    onClick = { context.shareNote(version.summaryText(draft)) },
                    iconTint = JaauKyaColors.Coral,
                )
            }

            // Slide Indicator Pills
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState())
                    .padding(horizontal = 18.dp, vertical = 4.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                slideLabels.forEachIndexed { idx, label ->
                    DarkFilterPill(
                        label = "${idx + 1}. $label",
                        selected = pagerState.currentPage == idx,
                        onClick = { scope.launch { pagerState.animateScrollToPage(idx) } },
                    )
                }
            }

            // Swipeable Slides
            HorizontalPager(
                state = pagerState,
                modifier = Modifier
                    .weight(1f)
                    .fillMaxWidth(),
                contentPadding = PaddingValues(horizontal = 20.dp, vertical = 14.dp),
                pageSpacing = 14.dp,
            ) { page ->
                Panel(
                    modifier = Modifier
                        .fillMaxSize()
                        .verticalScroll(rememberScrollState()),
                    containerColor = JaauKyaColors.SurfaceWhite,
                    cornerRadius = 30.dp,
                    padding = 22.dp,
                ) {
                    when (page) {
                        0 -> {
                            Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                                FamilyDestinationArt(trip, Modifier.size(168.dp))
                                Spacer(Modifier.height(16.dp))
                                StatusPill("Why we want to go", JaauKyaColors.PastelCream, JaauKyaColors.CoralDeep)
                                Spacer(Modifier.height(10.dp))
                                Text(trip.title, fontSize = 28.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                                Text(
                                    "${trip.origin} → ${trip.destination} · ${trip.dates}",
                                    fontSize = 13.sp,
                                    color = JaauKyaColors.Muted,
                                    fontWeight = FontWeight.SemiBold,
                                )
                                Spacer(Modifier.height(14.dp))
                                Text(
                                    text = version.note.ifBlank { "No personal note" },
                                    fontSize = 16.sp,
                                    color = JaauKyaColors.Charcoal,
                                    textAlign = TextAlign.Center,
                                    fontWeight = FontWeight.Medium,
                                )
                                if (version.promise.isNotBlank()) {
                                    Spacer(Modifier.height(16.dp))
                                    Box(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(18.dp))
                                            .background(JaauKyaColors.PastelMint)
                                            .padding(14.dp),
                                    ) {
                                        Text(
                                            text = "Updates: ${version.promise}",
                                            fontSize = 13.sp,
                                            fontWeight = FontWeight.SemiBold,
                                            color = JaauKyaColors.Charcoal,
                                        )
                                    }
                                }
                                val previous = review.previousVersionNumber
                                val diff = review.diffSincePrevious
                                if (previous != null && diff != null) {
                                    if (diff.changed.isNotEmpty() || diff.again.isNotEmpty()) {
                                        Spacer(Modifier.height(14.dp))
                                        Column(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .clip(RoundedCornerShape(18.dp))
                                                .background(JaauKyaColors.PastelCream)
                                                .padding(14.dp),
                                            verticalArrangement = Arrangement.spacedBy(4.dp),
                                        ) {
                                            Text("Changed since v$previous", fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, color = JaauKyaColors.CoralDeep)
                                            diff.changed.forEach { Text("• $it", fontSize = 12.sp, color = JaauKyaColors.Charcoal) }
                                            diff.again.forEach { Text("↻ Check again: $it", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.StatusAmber) }
                                        }
                                    }
                                }
                            }
                        }
                        1 -> {
                            StatusPill("Who’s coming", JaauKyaColors.PastelSky, JaauKyaColors.Charcoal)
                            Spacer(Modifier.height(14.dp))
                            Text("${trip.people.size} travelers", fontSize = 24.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                            Spacer(Modifier.height(12.dp))
                            trip.people.forEachIndexed { idx, member ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(vertical = 6.dp)
                                        .clip(RoundedCornerShape(18.dp))
                                        .background(JaauKyaColors.Canvas)
                                        .padding(14.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(38.dp)
                                            .clip(CircleShape)
                                            .background(if (idx % 2 == 0) JaauKyaColors.CoralSoft else JaauKyaColors.PastelSky),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Text(member.name.take(1).uppercase(), fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                                    }
                                    Text(member.name, fontWeight = FontWeight.Bold, fontSize = 15.sp, color = JaauKyaColors.Charcoal)
                                }
                            }
                        }
                        2 -> {
                            StatusPill("Plan & backup", JaauKyaColors.PastelSky, JaauKyaColors.Charcoal)
                            Spacer(Modifier.height(12.dp))
                            Text(plan.stay.ifBlank { "Stay TBD" }, fontSize = 21.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                            Text("${plan.bus} · ${plan.departure}", fontSize = 13.sp, color = JaauKyaColors.Muted)
                            Spacer(Modifier.height(14.dp))
                            plan.itinerary.forEach { stop ->
                                Row(Modifier.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                                    Text("D${stop.day} · ${stop.time}", Modifier.width(74.dp), fontSize = 12.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Muted)
                                    Box(Modifier.padding(end = 10.dp).size(8.dp).background(JaauKyaColors.Coral, CircleShape))
                                    Text(stop.title, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = JaauKyaColors.Charcoal)
                                }
                            }
                            if (plan.backup.isNotBlank()) {
                                Spacer(Modifier.height(14.dp))
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(16.dp))
                                        .background(JaauKyaColors.PastelMint)
                                        .padding(14.dp),
                                ) {
                                    Text("Indoor backup: ${plan.backup}", fontWeight = FontWeight.Bold, fontSize = 13.sp, color = JaauKyaColors.StatusGreen)
                                }
                            }
                        }
                        3 -> {
                            StatusPill("Quoted costs", JaauKyaColors.PastelCream, JaauKyaColors.CoralDeep)
                            Spacer(Modifier.height(12.dp))
                            if (version.costs && cost.shares.isNotEmpty()) {
                                Text("${money(cost.shares.min())} each", fontSize = 26.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
                                Spacer(Modifier.height(10.dp))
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
                                Text("Costs omitted from this version", color = JaauKyaColors.Muted)
                            }
                        }
                        4 -> {
                            StatusPill("$answered of ${trip.tasks.size} answered", JaauKyaColors.PastelMint, JaauKyaColors.StatusGreen)
                            Spacer(Modifier.height(12.dp))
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
                                        text = task.answer?.let { "${it.text} · ${it.owner} (${it.date})" } ?: st,
                                        fontSize = 12.sp,
                                        color = if (st == "Answered") JaauKyaColors.StatusGreen else JaauKyaColors.StatusAmber,
                                    )
                                }
                            }
                        }
                        5 -> {
                            StatusPill("Ask SafarSaathi", JaauKyaColors.PastelCream, JaauKyaColors.CoralDeep, icon = Icons.Rounded.AutoAwesome)
                            Spacer(Modifier.height(12.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                listOf("hi-IN" to "हिन्दी", "en-IN" to "English", "bn-IN" to "বাংলা").forEach { (code, label) ->
                                    DarkFilterPill(label, lang == code, { lang = code })
                                }
                            }
                            Spacer(Modifier.height(12.dp))
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                CircleIconButton(
                                    icon = Icons.Rounded.Mic,
                                    contentDescription = "Speak question",
                                    containerColor = JaauKyaColors.Coral,
                                    iconTint = Color.White,
                                    onClick = {
                                        try {
                                            voiceLauncher.launch(
                                                Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                                                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                                                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
                                                }
                                            )
                                        } catch (_: ActivityNotFoundException) {
                                            context.tell("Voice unavailable. Type your question.")
                                        }
                                    },
                                )
                                OutlinedTextField(
                                    value = askText,
                                    onValueChange = { askText = it },
                                    modifier = Modifier.weight(1f),
                                    placeholder = { Text("Hotel mein heater hai?", fontSize = 13.sp) },
                                    singleLine = true,
                                    shape = CircleShape,
                                )
                                CircleIconButton(
                                    icon = Icons.AutoMirrored.Rounded.Send,
                                    contentDescription = "Ask",
                                    containerColor = JaauKyaColors.Charcoal,
                                    iconTint = Color.White,
                                    onClick = {
                                        if (askText.isNotBlank()) {
                                            asking = true
                                            scope.launch {
                                                aws.askConcern(trip, askText.trim(), lang, version.number)
                                                    .onSuccess { analysis = it }
                                                    .onFailure { err ->
                                                        context.tell(err.message ?: "Unable to check right now, try again later")
                                                    }
                                                asking = false
                                            }
                                        }
                                    },
                                )
                            }
                            Spacer(Modifier.height(8.dp))
                            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                listOf("Hotel mein heater hai?", "সন্ধ্যা পাঁচটার মধ্যে ফিরে এসো", "Return fare?").forEach { sample ->
                                    Surface(
                                        onClick = {
                                            askText = sample
                                            asking = true
                                            scope.launch {
                                                aws.askConcern(trip, sample, lang, version.number)
                                                    .onSuccess { analysis = it }
                                                    .onFailure { err ->
                                                        context.tell(err.message ?: "Unable to check right now, try again later")
                                                    }
                                                asking = false
                                            }
                                        },
                                        shape = CircleShape,
                                        color = JaauKyaColors.SearchFill,
                                    ) {
                                        Text(sample, fontSize = 11.sp, color = JaauKyaColors.Charcoal, modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp))
                                    }
                                }
                            }
                            if (asking) {
                                Spacer(Modifier.height(10.dp))
                                LinearProgressIndicator(Modifier.fillMaxWidth(), color = JaauKyaColors.Coral)
                            }
                            analysis?.let { res ->
                                Spacer(Modifier.height(12.dp))
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(18.dp))
                                        .background(JaauKyaColors.PastelCream)
                                        .padding(14.dp),
                                    verticalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    Text(when (res.groundingStatus.toString()) {
                                    "RECORDED" -> "From the plan"
                                    "NEEDS_RECHECK" -> "Worth checking again"
                                    "TIMING_CONFLICT" -> "Times overlap"
                                    else -> "Still to confirm"
                                }, fontSize = 11.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.CoralDeep)
                                    Text(res.answerSummary, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
                                    res.citations.forEach { cit ->
                                        Text("${cit.owner} · ${cit.date} (${cit.source})", fontSize = 12.sp, color = JaauKyaColors.Muted)
                                    }
                                    if (onCreateCheck != null) res.suggestedChecklistTask?.let { sug ->
                                        CoralPillButton(
                                            text = "Add to group checklist",
                                            onClick = {
                                                onCreateCheck(sug.question, sug.item)
                                            },
                                        )
                                    }
                                }
                            }
                            if (onCreateCheck == null) {
                                FamilyFeedbackForm(aws, version, askText)
                            }
                        }
                    }
                }
            }

            // Bottom Pager Navigation Bar
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp, vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                TextButton(
                    enabled = pagerState.currentPage > 0,
                    onClick = { scope.launch { pagerState.animateScrollToPage(pagerState.currentPage - 1) } },
                ) {
                    Text("Back", color = JaauKyaColors.Charcoal, fontWeight = FontWeight.Bold)
                }
                Text(
                    text = "${pagerState.currentPage + 1} / ${slideLabels.size}",
                    fontSize = 13.sp,
                    fontWeight = FontWeight.Bold,
                    color = JaauKyaColors.Muted,
                )
                CoralPillButton(
                    text = if (pagerState.currentPage < slideLabels.lastIndex) "Next" else "Done",
                    onClick = {
                        if (pagerState.currentPage < slideLabels.lastIndex) {
                            scope.launch { pagerState.animateScrollToPage(pagerState.currentPage + 1) }
                        } else {
                            onClose()
                        }
                    },
                )
            }
        }
    }
}

@Composable
private fun FamilyFeedbackForm(aws: AwsGatewayClient, version: Version, question: String) {
    val scope = rememberCoroutineScope()
    var action by rememberSaveable { mutableStateOf("Ask") }
    var message by rememberSaveable { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var status by remember { mutableStateOf("") }
    Spacer(Modifier.height(16.dp))
    Text("Send feedback to the travelers", fontWeight = FontWeight.Bold)
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        listOf("Ask", "Change", "Looks good", "Let’s talk").forEach { label ->
            DarkFilterPill(label, label == action, { action = label })
        }
    }
    FamilyField("Your message", message) { message = it.take(500) }
    if (question.isNotBlank()) TextButton({ message = question.take(500) }) { Text("Use question above") }
    val body = message.trim().ifBlank { if (action == "Ask" || action == "Change") "" else action }
    Button(enabled = !sending && body.isNotEmpty(), onClick = {
        sending = true
        val feedback = Feedback("Plan", body, action = action)
        scope.launch {
            aws.submitFamilyFeedback(version.trip.id, version.number, feedback)
                .onSuccess { message = ""; status = "Your message was sent." }
                .onFailure { status = it.message ?: "Couldn’t send feedback." }
            sending = false
        }
    }) { Text(if (sending) "Sending…" else "Send feedback") }
    if (status.isNotEmpty()) Text(status)
}
