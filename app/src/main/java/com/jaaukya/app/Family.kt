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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties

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

private fun Version.details(): List<Pair<String, String>> = buildList {
    val p = trip.plan
    val group = trip.people.filter { it.consent && it.name.isNotBlank() && !it.name.startsWith("Traveler ") }.joinToString { it.name }
    add("Travelers" to listOf(trip.people.size.toString(), group).filter(String::isNotBlank).joinToString(" · "))
    add("Stay" to p.stay.ifBlank { "To decide" })
    add("Outing" to p.outing.ifBlank { "To decide" })
    add("Return" to listOf(p.bus, p.departure).filter(String::isNotBlank).joinToString(" · ").ifBlank { "To decide" })
    if (p.backup.isNotBlank()) add("Backup" to p.backup)
    if (costs) {
        val bill = trip.cost
        val lines = mutableListOf<String>()
        if (bill.shares.isNotEmpty() && bill.total > 0) lines += "Estimate from " + money(bill.shares.min()) + " each"
        if (bill.missing.isNotEmpty()) lines += "Still open · " + bill.missing.joinToString()
        add("Budget" to lines.joinToString("\n").ifBlank { "To decide" })
    }
    p.itinerary.sortedWith(compareBy({ it.day }, { it.time })).groupBy { it.day }.forEach { (day, stops) ->
        add("Day $day" to stops.joinToString("\n") { "${it.time}  ${it.title}" })
    }
    trip.tasks.filter { it.visible }.forEach { task ->
        val status = trip.status(task)
        val answer = task.answer?.takeUnless { status == "Check again" }
        val body = listOf(status, if (costs) answer?.text.orEmpty() else "", answer?.owner ?: task.owner, answer?.date.orEmpty()).filter(String::isNotBlank)
        add(task.question to body.joinToString(" · "))
    }
    if (promise.isNotBlank()) add("Next message" to promise)
}

private fun Version.message() = buildString {
    appendLine("Jaau Kya? • ${trip.title} · v$number")
    appendLine(trip.dates)
    if (note.isNotBlank()) appendLine(note)
    details().forEach { (label, text) -> appendLine("\n$label\n$text") }
}

@Composable
fun Family(t: Trip, update: (Trip) -> Unit) {
    val context = LocalContext.current
    var editing by rememberSaveable(t.id) { mutableStateOf(false) }
    var selected by rememberSaveable(t.id) { mutableStateOf<Int?>(null) }
    var forwarding by remember(t.id) { mutableStateOf<Feedback?>(null) }
    var checkIn by rememberSaveable(t.id) { mutableStateOf(false) }
    val versions = t.versions.filterNot { it.revoked }.asReversed()

    Panel {
        Image(painterResource(art(t.art)), null,
            Modifier.fillMaxWidth().height(140.dp).clip(RoundedCornerShape(18.dp)), contentScale = ContentScale.Crop)
        Spacer(Modifier.height(14.dp))
        Text("Show them the plan", color = Ink, fontWeight = FontWeight.Bold, fontSize = 21.sp)
        Text("${t.people.size} travelers  ·  ${t.open.count { it.visible }} open questions", color = Muted)
        Spacer(Modifier.height(12.dp))
        Button({ editing = true }, Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
            Icon(Icons.Rounded.AutoAwesome, null, Modifier.size(18.dp))
            Spacer(Modifier.width(8.dp))
            Text(if (versions.isEmpty()) "Make a family card" else "Make a new version")
        }
    }
    if (editing) {
        var who by rememberSaveable { mutableStateOf(versions.firstOrNull()?.recipient ?: "Mum") }
        var note by rememberSaveable { mutableStateOf(t.reason) }
        var promise by rememberSaveable { mutableStateOf("") }
        var names by rememberSaveable { mutableStateOf(false) }
        var costs by rememberSaveable { mutableStateOf(true) }
        Editor("Family card", { editing = false }, {
            val next = t.publish(who.trim().ifBlank { "Family" }, note.trim(), names, costs, promise.trim())
            update(next)
            selected = next.versions.last().number
            editing = false
        }) {
            FamilyField("For", who) { who = it }
            FamilyField("Personal note", note) { note = it }
            FamilyField("When will you message?", promise) { promise = it }
            FamilyToggle("Include opted-in names", names) { names = it }
            FamilyToggle("Include prices and written answers", costs) { costs = it }
            Text("Saved on this phone. Review before sharing.", color = Muted, fontSize = 13.sp)
        }
    }
    versions.forEach { version ->
        Panel(onClick = { selected = version.number }) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text("For ${version.recipient}  ·  v${version.number}", color = Ink, fontWeight = FontWeight.Bold)
                    Text(version.date, color = Muted, fontSize = 13.sp)
                }
                Icon(Icons.Rounded.ChevronRight, "Open family card", tint = Blue)
            }
            version.feedback.forEach { response ->
                HorizontalDivider(Modifier.padding(vertical = 10.dp))
                Text(response.action + " · " + response.item, color = Blue, fontSize = 13.sp)
                Text(response.text, color = Ink)
                if (response.action == "Ask" || response.action == "Change") {
                    TextButton({ forwarding = response }) { Text("Make a checklist item") }
                }
            }
        }
    }
    OutlinedButton({ checkIn = true }, Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
        Icon(Icons.Rounded.ChatBubbleOutline, null, Modifier.size(18.dp))
        Spacer(Modifier.width(8.dp))
        Text("Quick update")
    }
    if (t.checkIns.isNotEmpty()) {
        Panel {
            Text("Saved updates", color = Ink, fontWeight = FontWeight.Bold)
            t.checkIns.asReversed().forEach { line ->
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(line, Modifier.weight(1f), color = Muted)
                    IconButton({ context.shareNote(line) }) { Icon(Icons.Rounded.Share, "Share update", tint = Blue) }
                }
            }
        }
    }
    if (checkIn) {
        var value by rememberSaveable { mutableStateOf("We’ve arrived") }
        Editor("Quick update", { checkIn = false }, {
            if (value.isBlank()) context.tell("Write an update") else {
                val message = "${value.trim()} · ${now()}"
                update(t.copy(checkIns = t.checkIns + message))
                checkIn = false
                context.shareNote(message)
            }
        }) {
            ChoiceStrip(listOf("We’ve arrived", "On our way", "I’ll call later"), value) { value = it }
            FamilyField("Message", value) { value = it }
            Text("Save to open the share sheet.", color = Muted)
        }
    }
    forwarding?.let { response ->
        var question by rememberSaveable { mutableStateOf(response.text) }
        var item by rememberSaveable { mutableStateOf(response.item) }
        Editor("New group question", { forwarding = null }, {
            if (question.isBlank()) context.tell("Write a question") else {
                update(t.copy(tasks = t.tasks + Task(question.trim(), item, visible = false)))
                forwarding = null
                context.tell("Added to checklist")
            }
        }) {
            FamilyField("What should friends see?", question) { question = it }
            ChoiceStrip(items, item) { item = it }
        }
    }
    versions.find { it.number == selected }?.let { version ->
        val previous = versions.firstOrNull { it.number < version.number && it.recipient == version.recipient }
        FamilyReview(version, previous, { selected = null }) {
            update(t.respond(version.number, it))
            selected = null
            context.tell("Feedback saved on this phone")
        }
    }
}

@Composable
private fun FamilyField(label: String, value: String, change: (String) -> Unit) {
    OutlinedTextField(value, change, Modifier.fillMaxWidth(), label = { Text(label) }, shape = RoundedCornerShape(15.dp))
}

@Composable
private fun FamilyToggle(label: String, checked: Boolean, change: (Boolean) -> Unit) {
    Row(verticalAlignment = Alignment.CenterVertically) {
        Text(label, Modifier.weight(1f))
        Switch(checked, change)
    }
}

@Composable
private fun ChoiceStrip(options: List<String>, selected: String, change: (String) -> Unit) {
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        options.forEach { label ->
            FilterChip(label == selected, { change(label) }, { Text(label) })
        }
    }
}

@Composable
private fun FamilyReview(v: Version, prev: Version?, close: () -> Unit, record: (Feedback) -> Unit) {
    val context = LocalContext.current
    var reply by rememberSaveable { mutableStateOf(false) }
    Dialog(close, properties = DialogProperties(usePlatformDefaultWidth = false)) {
        Column(Modifier.fillMaxSize().background(Color(0xFFF5F7FC)).safeDrawingPadding()) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                IconButton(close) { Icon(Icons.Rounded.Close, "Close", tint = Ink) }
                Text("For ${v.recipient}  ·  v${v.number}", Modifier.weight(1f), color = Ink, fontWeight = FontWeight.Bold)
                IconButton({ context.shareNote(v.message()) }) { Icon(Icons.Rounded.Share, "Share as text", tint = Blue) }
            }
            Column(Modifier.fillMaxWidth().weight(1f).verticalScroll(rememberScrollState()).padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Image(painterResource(art(v.trip.art)), null, Modifier.fillMaxWidth().height(165.dp)
                    .clip(RoundedCornerShape(24.dp)), contentScale = ContentScale.Crop)
                Text(v.trip.title, fontSize = 30.sp, fontWeight = FontWeight.Bold, color = Ink)
                Text(v.trip.dates, color = Blue, fontWeight = FontWeight.SemiBold)
                if (v.note.isNotBlank()) Text(v.note, color = Ink, fontSize = 17.sp)
                val details = v.details()
                if (prev != null) {
                    val old = prev.details()
                    val changed = ((details - old.toSet()) + (old - details.toSet())).map { it.first }.distinct()
                    // Only name fields present in this snapshot.
                    val labels = changed.filter { label -> details.any { it.first == label } }
                    if (labels.isNotEmpty()) Panel {
                        Text("Changed since v${prev.number}", color = Blue, fontWeight = FontWeight.Bold)
                        Text(labels.joinToString(), color = Ink)
                    }
                }
                Panel {
                    details.forEachIndexed { index, (label, text) ->
                        if (index != 0) HorizontalDivider(Modifier.padding(vertical = 13.dp))
                        Text(label, color = Muted, fontSize = 13.sp)
                        Text(text, color = Ink, fontWeight = FontWeight.Medium)
                    }
                }
            }
            Row(Modifier.padding(horizontal = 16.dp, vertical = 10.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton({ context.shareNote(v.message()) }, Modifier.weight(1f)) { Text("Share text") }
                Button({ reply = true }, Modifier.weight(1f)) { Text("Reply here") }
            }
        }
    }
    if (reply) FamilyReply({ reply = false }, record)
}

@Composable
private fun FamilyReply(cancel: () -> Unit, record: (Feedback) -> Unit) {
    var text by rememberSaveable { mutableStateOf("") }
    var action by rememberSaveable { mutableStateOf("Ask") }
    var item by rememberSaveable { mutableStateOf("Plan") }
    var locale by rememberSaveable { mutableStateOf("English") }
    val context = LocalContext.current
    val voice = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (result.resultCode == Activity.RESULT_OK) {
            result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.let {
                text = listOf(text, it).filter(String::isNotBlank).joinToString(" ")
            }
        }
    }
    Editor("Reply on this phone", cancel, {
        if (text.isBlank() && action in listOf("Ask", "Change")) context.tell("Add a message")
        else record(Feedback(item, text.trim().ifBlank { action }, action = action))
    }) {
        ChoiceStrip(listOf("Ask", "Change", "Looks good", "Let’s talk"), action) { action = it }
        ChoiceStrip(items, item) { item = it }
        FamilyField("Message", text) { text = it }
        ChoiceStrip(listOf("English", "हिन्दी", "বাংলা"), locale) { locale = it }
        TextButton({
            val code = when (locale) { "हिन्दी" -> "hi-IN"; "বাংলা" -> "bn-IN"; else -> "en-IN" }
            try {
                voice.launch(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    putExtra(RecognizerIntent.EXTRA_LANGUAGE, code)
                })
            } catch (_: ActivityNotFoundException) { context.tell("Voice unavailable. Type your message.") }
        }) { Icon(Icons.Rounded.Mic, null); Text(" Dictate with Android") }
    }
}
