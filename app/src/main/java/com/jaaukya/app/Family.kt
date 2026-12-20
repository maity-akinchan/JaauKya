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

private fun Version.summaryText(): String = buildString {
    val p = trip.plan
    appendLine("Jaau Kya? · ${trip.title} (v$number)")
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
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var editing by rememberSaveable(t.id) { mutableStateOf(false) }
    var selected by rememberSaveable(t.id) {
        mutableStateOf<Int?>(if (openFirstDeckOnStart) t.versions.lastOrNull { !it.revoked }?.number else null)
    }
    var forwarding by remember(t.id) { mutableStateOf<Feedback?>(null) }
    var checkIn by rememberSaveable(t.id) { mutableStateOf(false) }
    val versions = t.versions.filterNot { it.revoked }.asReversed()

    // Ensure demo deck opens seamlessly when requested by screenshot tests
    LaunchedEffect(openFirstDeckOnStart) {
        if (openFirstDeckOnStart && selected == null) {
            val next = if (versions.isEmpty()) {
                val created = t.publish(
                    recipient = "Mum",
                    note = t.reason,
                    names = true,
                    costs = true,
                    promise = "We’ll message right after check-in and before boarding.",
                )
                update(created)
                created.versions.last().number
            } else {
                versions.first().number
            }
            selected = next
        }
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
                text = "Preview deck",
                leadingIcon = Icons.Rounded.AutoAwesome,
                onClick = {
                    if (versions.isEmpty()) {
                        val next = t.publish(
                            recipient = "Mum",
                            note = t.reason,
                            names = true,
                            costs = true,
                            promise = "We’ll message after check-in and before boarding.",
                        )
                        update(next)
                        selected = next.versions.last().number
                    } else {
                        selected = versions.first().number
                    }
                },
                modifier = Modifier.weight(1f),
            )
            CoralPillButton(
                text = "Customize",
                onClick = { editing = true },
                soft = true,
            )
        }
    }

    // Published Versions
    versions.forEach { version ->
        Panel(onClick = { selected = version.number }) {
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
                CoralPillButton(text = "Open deck", onClick = { selected = version.number }, soft = true)
            }
            version.feedback.forEach { response ->
                HorizontalDivider(Modifier.padding(vertical = 10.dp), color = JaauKyaColors.Divider)
                Text("${response.action} · ${response.item}", color = JaauKyaColors.Coral, fontSize = 12.sp, fontWeight = FontWeight.Bold)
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
        var who by rememberSaveable { mutableStateOf(versions.firstOrNull()?.recipient ?: "Mum") }
        var note by rememberSaveable { mutableStateOf(t.reason) }
        var promise by rememberSaveable { mutableStateOf("We’ll message after check-in and before boarding.") }
        var names by rememberSaveable { mutableStateOf(true) }
        var costs by rememberSaveable { mutableStateOf(true) }
        Editor("Family deck", { editing = false }, {
            val next = t.publish(who.trim().ifBlank { "Family" }, note.trim(), names, costs, promise.trim())
            update(next)
            selected = next.versions.last().number
            editing = false
        }, confirmLabel = "Create deck") {
            FamilyField("For", who) { who = it }
            FamilyField("Personal note", note) { note = it }
            FamilyField("When will you message?", promise) { promise = it }
            FamilyToggle("Include consented names", names) { names = it }
            FamilyToggle("Include quotes & answers", costs) { costs = it }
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
    versions.find { it.number == selected }?.let { version ->
        val previous = versions.firstOrNull { it.number < version.number && it.recipient == version.recipient }
        FamilySwipeDeckDialog(
            version = version,
            previous = previous,
            aws = aws,
            onClose = { selected = null },
            onRecordFeedback = { fb ->
                update(t.respond(version.number, fb))
                context.tell("Saved feedback on v${version.number}")
            },
            onCreateCheck = { q, cat ->
                update(t.copy(tasks = t.tasks + Task(q, cat, visible = true)))
                context.tell("Added check to group list")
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
private fun FamilySwipeDeckDialog(
    version: Version,
    previous: Version?,
    aws: AwsGatewayClient,
    onClose: () -> Unit,
    onRecordFeedback: (Feedback) -> Unit,
    onCreateCheck: (String, String) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val slideLabels = listOf("Why", "Group", "Plan", "Quotes", "Checks", "Ask")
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
                        text = "For ${version.recipient} · v${version.number}",
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 16.sp,
                        color = JaauKyaColors.Charcoal,
                    )
                    Text("${trip.title} · ${trip.dates}", fontSize = 12.sp, color = JaauKyaColors.Muted)
                }
                CircleIconButton(
                    icon = Icons.Rounded.Share,
                    contentDescription = "Share deck",
                    onClick = { context.shareNote(version.summaryText()) },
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
                                    text = version.note.ifBlank { trip.reason },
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
                                if (previous != null) {
                                    val diff = trip.diff(previous.trip)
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
                                            Text("Changed since v${previous.number}", fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, color = JaauKyaColors.CoralDeep)
                                            diff.changed.take(3).forEach { Text("• $it", fontSize = 12.sp, color = JaauKyaColors.Charcoal) }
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
                            StatusPill("Mum Asked · Voice & Q&A", JaauKyaColors.PastelCream, JaauKyaColors.CoralDeep, icon = Icons.Rounded.AutoAwesome)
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
                                    Text(res.groundingStatus.replace('_', ' '), fontSize = 11.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.CoralDeep)
                                    Text(res.answerSummary, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
                                    res.citations.forEach { cit ->
                                        Text("${cit.owner} · ${cit.date} (${cit.source})", fontSize = 12.sp, color = JaauKyaColors.Muted)
                                    }
                                    res.suggestedChecklistTask?.let { sug ->
                                        CoralPillButton(
                                            text = "Add to group checklist",
                                            onClick = {
                                                onCreateCheck(sug.question, sug.item)
                                                onRecordFeedback(Feedback(sug.item, sug.question, action = "Ask"))
                                            },
                                        )
                                    }
                                }
                            }
                            Spacer(Modifier.height(16.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                CoralPillButton(
                                    text = "Looks good",
                                    onClick = { onRecordFeedback(Feedback("Plan", "Proposal v${version.number} looks good", action = "Looks good")) },
                                    modifier = Modifier.weight(1f),
                                )
                                CoralPillButton(
                                    text = "Let’s talk",
                                    onClick = { onRecordFeedback(Feedback("Plan", "Let’s discuss open checks", action = "Let’s talk")) },
                                    soft = true,
                                    modifier = Modifier.weight(1f),
                                )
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
