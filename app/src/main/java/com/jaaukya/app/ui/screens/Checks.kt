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
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.LocalDate

@Composable
fun Checks(t: Trip, update: (Trip) -> Unit) {
    var filter by rememberSaveable(t.id) { mutableStateOf("All") }
    var adding by rememberSaveable(t.id) { mutableStateOf(false) }
    var activeId by rememberSaveable(t.id) { mutableStateOf<String?>(null) }
    var editingId by rememberSaveable(t.id) { mutableStateOf<String?>(null) }
    val answered = t.tasks.size - t.open.size
    val recheckCount = t.tasks.count { t.status(it) == "Check again" }

    Panel(containerColor = JaauKyaColors.PastelCream) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(
                    text = "Trip checks",
                    fontSize = 21.sp,
                    fontWeight = FontWeight.ExtraBold,
                    color = JaauKyaColors.Charcoal,
                )
                Text(
                    text = "$answered of ${t.tasks.size} answered",
                    fontSize = 13.sp,
                    color = JaauKyaColors.Muted,
                    fontWeight = FontWeight.SemiBold,
                )
            }
            CircleIconButton(
                icon = Icons.Rounded.Add,
                contentDescription = "Add a question",
                onClick = { adding = true },
                containerColor = JaauKyaColors.Coral,
                iconTint = JaauKyaColors.SurfaceWhite,
            )
        }
        Spacer(Modifier.height(14.dp))
        LinearProgressIndicator(
            progress = { if (t.tasks.isEmpty()) 0f else answered.toFloat() / t.tasks.size },
            modifier = Modifier
                .fillMaxWidth()
                .height(8.dp)
                .clip(CircleShape),
            color = JaauKyaColors.Coral,
            trackColor = JaauKyaColors.SurfaceWhite,
        )
    }

    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        DarkFilterPill("All (${t.tasks.size})", filter == "All", { filter = "All" })
        DarkFilterPill("Open (${t.open.size})", filter == "Open", { filter = "Open" })
        if (recheckCount > 0) {
            DarkFilterPill("Recheck ($recheckCount)", filter == "Recheck", { filter = "Recheck" })
        }
    }

    val displayed = when (filter) {
        "Open" -> t.open
        "Recheck" -> t.tasks.filter { t.status(it) == "Check again" }
        else -> t.tasks
    }

    if (displayed.isEmpty()) {
        Panel {
            Text(
                text = if (t.tasks.isEmpty()) "No questions yet" else "All caught up here",
                color = JaauKyaColors.Charcoal,
                fontWeight = FontWeight.Bold,
            )
            if (t.tasks.isEmpty()) {
                Spacer(Modifier.height(10.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    CoralPillButton("Winter template", { update(t.copy(tasks = winterTasks())) })
                    CoralPillButton("Add custom", { adding = true }, soft = true)
                }
            }
        }
    }

    displayed.forEach { task ->
        val status = t.status(task)
        val (badgeBg, badgeFg) = when (status) {
            "Answered" -> JaauKyaColors.PastelMint to JaauKyaColors.StatusGreen
            "Check again" -> JaauKyaColors.PastelCream to JaauKyaColors.StatusAmber
            "Open" -> JaauKyaColors.PastelSky to JaauKyaColors.Charcoal
            else -> JaauKyaColors.PastelBlush to JaauKyaColors.StatusAmber
        }
        val isExpanded = activeId == task.id
        Column(Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier.fillMaxWidth().combinedClickable(
                    onClick = { activeId = if (isExpanded) null else task.id },
                    onLongClickLabel = "Edit check",
                    onLongClick = { editingId = task.id },
                ).padding(vertical = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(32.dp)
                        .clip(CircleShape)
                        .background(badgeBg),
                    contentAlignment = Alignment.Center,
                ) {
                    when (status) {
                        "Answered" -> Icon(Icons.Rounded.Check, null, Modifier.size(19.dp), tint = badgeFg)
                        "Check again" -> Icon(Icons.Rounded.Refresh, null, Modifier.size(19.dp), tint = badgeFg)
                        else -> Icon(Icons.Rounded.RadioButtonUnchecked, null, Modifier.size(18.dp), tint = badgeFg)
                    }
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(task.question, color = JaauKyaColors.Charcoal, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                    Text(
                        listOf(task.item, task.owner.ifBlank { "Unassigned" }, task.due)
                            .filter { it.isNotBlank() }
                            .joinToString(" · "),
                        fontSize = 12.sp,
                        color = JaauKyaColors.Muted,
                    )
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        StatusPill(
                            text = if (status == "Open" && task.owner.isNotBlank()) "Assigned" else status,
                            backgroundColor = badgeBg,
                            contentColor = badgeFg,
                        )
                    }
                    task.answer?.takeIf { status == "Answered" && it.text.isNotBlank() && !isExpanded }?.let { answer ->
                        Text(
                            text = answer.text,
                            fontSize = 12.sp,
                            color = JaauKyaColors.Muted,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                Icon(
                    if (isExpanded) Icons.Rounded.ExpandLess else Icons.Rounded.ExpandMore,
                    null,
                    tint = JaauKyaColors.Muted,
                    modifier = Modifier.size(20.dp),
                )
            }
            if (isExpanded) {
                Spacer(Modifier.height(12.dp))
                HorizontalDivider(color = JaauKyaColors.Canvas)
                Spacer(Modifier.height(10.dp))
                InlineCheckAnswerEditor(t = t, task = task, update = update, onDone = { activeId = null })
            }
            HorizontalDivider()
        }
    }

    t.tasks.find { it.id == editingId }?.let { original ->
        CheckQuestionEditor(original, close = { editingId = null }) { edited ->
            update(t.copy(tasks = t.tasks.map { if (it.id == edited.id) edited else it }))
            editingId = null
        }
    }
    if (adding) {
        CheckQuestionEditor(null, close = { adding = false }) { task ->
            update(t.copy(tasks = t.tasks + task))
            adding = false
        }
    }
}

@Composable
private fun CheckQuestionEditor(task: Task?, close: () -> Unit, save: (Task) -> Unit) {
    var question by rememberSaveable(task?.id) { mutableStateOf(task?.question.orEmpty()) }
    var item by rememberSaveable(task?.id) { mutableStateOf(task?.item ?: "Stay") }
    var owner by rememberSaveable(task?.id) { mutableStateOf(task?.owner.orEmpty()) }
    var due by rememberSaveable(task?.id) { mutableStateOf(task?.due.orEmpty()) }
    var required by rememberSaveable(task?.id) { mutableStateOf(task?.required ?: true) }
    var visible by rememberSaveable(task?.id) { mutableStateOf(task?.visible ?: true) }
    var error by rememberSaveable { mutableStateOf(false) }

    Editor(
        title = if (task == null) "New check" else "Edit check",
        onDismiss = close,
        onSave = {
            error = question.isBlank()
            if (!error) {
                save(
                    (task ?: Task(question.trim())).copy(
                        question = question.trim(),
                        item = item,
                        owner = owner.trim(),
                        due = due.trim(),
                        required = required,
                        visible = visible,
                    )
                )
            }
        },
    ) {
        OutlinedTextField(
            value = question,
            onValueChange = { question = it; error = false },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Question") },
            shape = RoundedCornerShape(16.dp),
            isError = error,
            supportingText = if (error) ({ Text("Enter a question") }) else null,
        )
        CheckDropdown("Linked to", item, items) { item = it }
        CheckField("Assigned friend", owner) { owner = it }
        CheckField("Due date", due) { due = it }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Required for review", Modifier.weight(1f), fontSize = 13.sp)
            Switch(required, { required = it })
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Show to family", Modifier.weight(1f), fontSize = 13.sp)
            Switch(visible, { visible = it })
        }
    }
}

@Composable
private fun InlineCheckAnswerEditor(t: Trip, task: Task, update: (Trip) -> Unit, onDone: () -> Unit) {
    var editing by rememberSaveable(task.id) { mutableStateOf(false) }
    var response by rememberSaveable(task.id) { mutableStateOf("") }
    var source by rememberSaveable(task.id) { mutableStateOf("") }
    var expiry by rememberSaveable(task.id) { mutableStateOf("") }
    var result by rememberSaveable(task.id) { mutableStateOf("Answered") }
    var error by rememberSaveable(task.id) { mutableStateOf(false) }
    var badDate by rememberSaveable(task.id) { mutableStateOf(false) }

    if (editing) {
        CheckQuestionEditor(task, close = { editing = false }) { changed ->
            update(t.copy(tasks = t.tasks.map { if (it.id == changed.id) changed else it }))
            editing = false
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        task.answers.asReversed().forEach { answer ->
            Surface(color = JaauKyaColors.Canvas, shape = RoundedCornerShape(14.dp)) {
                Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text(answer.text.ifBlank { answer.result }, color = JaauKyaColors.Charcoal, fontWeight = FontWeight.Medium, fontSize = 13.sp)
                    val details = listOf(answer.owner, answer.source, answer.date).filter { it.isNotBlank() }
                    Text(details.joinToString(" · "), color = JaauKyaColors.Muted, fontSize = 11.sp)
                }
            }
        }

        CheckDropdown("Outcome", result, listOf("Answered", "Couldn't confirm", "Doesn't fit")) { result = it }
        OutlinedTextField(
            value = response,
            onValueChange = { response = it; error = false },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("What did you learn?") },
            shape = RoundedCornerShape(16.dp),
            isError = error,
            supportingText = if (error) ({ Text("Enter the answer") }) else null,
        )
        CheckField("Source (e.g. Phone call, Website)", source) { source = it }
        OutlinedTextField(
            value = expiry,
            onValueChange = { expiry = it; badDate = false },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Recheck date (YYYY-MM-DD)") },
            shape = RoundedCornerShape(16.dp),
            isError = badDate,
            supportingText = if (badDate) ({ Text("Use YYYY-MM-DD") }) else null,
            singleLine = true,
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            TextButton(onClick = { editing = true }) { Text("Edit question", color = JaauKyaColors.Muted) }
            CoralPillButton(
                text = "Save answer",
                onClick = {
                    error = response.isBlank() && result != "Couldn't confirm"
                    badDate = expiry.isNotBlank() && runCatching { LocalDate.parse(expiry.trim()) }.isFailure
                    if (!error && !badDate) {
                        update(t.answer(task, response.trim(), source.trim(), result = result, expiry = expiry.trim()))
                        onDone()
                    }
                },
            )
        }
    }
}

@Composable
private fun CheckField(label: String, value: String, change: (String) -> Unit) {
    OutlinedTextField(
        value = value,
        onValueChange = change,
        modifier = Modifier.fillMaxWidth(),
        label = { Text(label) },
        shape = RoundedCornerShape(16.dp),
        singleLine = true,
    )
}

@Composable
private fun CheckDropdown(label: String, current: String, options: List<String>, choose: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        OutlinedButton(onClick = { open = true }, modifier = Modifier.fillMaxWidth(), shape = CircleShape) {
            Text(label, Modifier.weight(1f), color = JaauKyaColors.Muted)
            Text(current, color = JaauKyaColors.Charcoal, fontWeight = FontWeight.Bold)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            options.forEach { option ->
                DropdownMenuItem(text = { Text(option) }, onClick = { choose(option); open = false })
            }
        }
    }
}
