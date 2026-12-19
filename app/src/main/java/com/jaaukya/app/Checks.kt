package com.jaaukya.app

import java.time.LocalDate
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
fun Checks(t: Trip, update: (Trip) -> Unit) {
    var showOpen by rememberSaveable(t.id) { mutableStateOf(false) }
    var adding by rememberSaveable(t.id) { mutableStateOf(false) }
    var activeId by rememberSaveable(t.id) { mutableStateOf<String?>(null) }
    val answered = t.tasks.size - t.open.size

    Panel {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text("Trip checklist", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, color = Ink)
                Text("$answered of ${t.tasks.size} answered", style = MaterialTheme.typography.bodyMedium, color = Muted)
            }
            FilledTonalIconButton(onClick = { adding = true }) {
                Icon(Icons.Rounded.Add, contentDescription = "Add a question")
            }
        }
        Spacer(Modifier.height(12.dp))
        LinearProgressIndicator(
            progress = { if (t.tasks.isEmpty()) 0f else answered.toFloat() / t.tasks.size },
            modifier = Modifier.fillMaxWidth().height(6.dp),
            color = Blue,
            trackColor = Blue.copy(alpha = .12f)
        )
    }

    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        FilterChip(selected = !showOpen, onClick = { showOpen = false }, label = { Text("All ${t.tasks.size}") })
        FilterChip(selected = showOpen, onClick = { showOpen = true }, label = { Text("Needs attention ${t.open.size}") })
    }

    val displayed = if (showOpen) t.open else t.tasks
    if (displayed.isEmpty()) {
        Panel {
            Text(if (t.tasks.isEmpty()) "No questions yet" else "No open questions", color = Ink)
            if (t.tasks.isEmpty()) {
                TextButton(onClick = { adding = true }) { Text("Add a question") }
                TextButton(onClick = { update(t.copy(tasks = winterTasks())) }) {
                    Text("Use winter checklist")
                }
            }
        }
    }
    displayed.forEach { task ->
        val status = t.status(task)
        val accent = when (status) {
            "Answered" -> Color(0xFF146D5D)
            "Open" -> Blue
            else -> Color(0xFF934B17)
        }
        Panel(onClick = { activeId = task.id }) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Box(
                    Modifier.size(38.dp).background(accent.copy(alpha = .09f), RoundedCornerShape(12.dp)),
                    contentAlignment = Alignment.Center
                ) {
                    when (status) {
                        "Answered" -> Icon(Icons.Rounded.Check, null, Modifier.size(19.dp), tint = accent)
                        "Check again" -> Icon(Icons.Rounded.Refresh, null, Modifier.size(19.dp), tint = accent)
                        else -> Text("?", color = accent, fontWeight = FontWeight.Bold)
                    }
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(task.question, color = Ink, fontWeight = FontWeight.SemiBold)
                    Text(
                        listOf(task.item, task.owner.ifBlank { "Unassigned" }, task.due).filter { it.isNotBlank() }.joinToString("  ·  "),
                        style = MaterialTheme.typography.bodySmall, color = Muted
                    )
                    Text(
                        if (status == "Open" && task.owner.isNotBlank()) "Assigned" else status,
                        style = MaterialTheme.typography.labelMedium, color = accent
                    )
                    task.answer?.takeIf { status == "Answered" && it.text.isNotBlank() }?.let { answer ->
                        Text(
                            answer.text,
                            style = MaterialTheme.typography.bodySmall,
                            color = Muted,
                            maxLines = 2,
                            overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis
                        )
                    }
                }
                Icon(Icons.Rounded.ChevronRight, null, tint = Muted, modifier = Modifier.size(20.dp))
            }
        }
    }

    if (adding) {
        CheckQuestionEditor(null, close = { adding = false }) { task ->
            update(t.copy(tasks = t.tasks + task))
            adding = false
        }
    }
    t.tasks.find { it.id == activeId }?.let { task ->
        CheckDetails(t, task, update, close = { activeId = null })
    }
}

@Composable
private fun CheckQuestionEditor(task: Task?, close: () -> Unit, save: (Task) -> Unit) {
    var question by rememberSaveable(task?.id) { mutableStateOf(task?.question.orEmpty()) }
    var item by rememberSaveable(task?.id) { mutableStateOf(task?.item ?: "Stay") }
    var owner by rememberSaveable(task?.id) { mutableStateOf(task?.owner.orEmpty()) }
    var due by rememberSaveable(task?.id) { mutableStateOf(task?.due.orEmpty()) }
    var required by rememberSaveable(task?.id) { mutableStateOf(task?.required ?: true) }
    var visible by rememberSaveable(task?.id) { mutableStateOf(task?.visible ?: false) }
    var error by rememberSaveable { mutableStateOf(false) }

    Editor(
        title = if (task == null) "New question" else "Edit question",
        onDismiss = close,
        onSave = {
            error = question.isBlank()
            if (!error) {
                save((task ?: Task(question.trim())).copy(
                    question = question.trim(),
                    item = item,
                    owner = owner.trim(),
                    due = due.trim(),
                    required = required,
                    visible = visible
                ))
            }
        }
    ) {
        OutlinedTextField(question, { question = it; error = false }, Modifier.fillMaxWidth(),
            label = { Text("Question") }, isError = error,
            supportingText = if (error) ({ Text("Enter a question") }) else null)
        CheckDropdown("Linked to", item, items) { item = it }
        CheckField("Owner", owner) { owner = it }
        CheckField("Due date", due) { due = it }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Required for group review", Modifier.weight(1f))
            Switch(required, { required = it })
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Show in family proposal", Modifier.weight(1f))
            Switch(visible, { visible = it })
        }
    }
}

@Composable
private fun CheckDetails(t: Trip, task: Task, update: (Trip) -> Unit, close: () -> Unit) {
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
        return
    }

    Editor(task.question, close, {
        error = response.isBlank() && result != "Couldn't confirm"
        badDate = expiry.isNotBlank() && runCatching { LocalDate.parse(expiry.trim()) }.isFailure
        if (!error && !badDate) {
            update(t.answer(task, response.trim(), source.trim(), result = result, expiry = expiry.trim()))
            close()
        }
    }) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(t.status(task), Modifier.weight(1f), color = Muted, style = MaterialTheme.typography.labelLarge)
            TextButton(onClick = { editing = true }) { Text("Edit question") }
        }

        task.answers.asReversed().forEach { answer ->
            Surface(color = Blue.copy(alpha = .07f), shape = RoundedCornerShape(12.dp)) {
                Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(answer.text.ifBlank { answer.result }, color = Ink)
                    val details = listOf(answer.owner, answer.source, answer.date).filter { it.isNotBlank() }
                    Text(details.joinToString(" · "), color = Muted, style = MaterialTheme.typography.bodySmall)
                }
            }
        }

        CheckDropdown("Outcome", result, listOf("Answered", "Couldn't confirm", "Doesn't fit")) { result = it }
        OutlinedTextField(response, { response = it; error = false }, Modifier.fillMaxWidth(),
            label = { Text("Answer") }, isError = error,
            supportingText = if (error) ({ Text("Enter the answer") }) else null)
        CheckField("Source or method", source) { source = it }
        OutlinedTextField(
            expiry,
            { expiry = it; badDate = false },
            Modifier.fillMaxWidth(),
            label = { Text("Recheck date (YYYY-MM-DD)") },
            isError = badDate,
            supportingText = if (badDate) ({ Text("Enter a valid date") }) else null,
            singleLine = true
        )
    }
}

@Composable
private fun CheckField(label: String, value: String, change: (String) -> Unit) {
    OutlinedTextField(value, change, Modifier.fillMaxWidth(), label = { Text(label) }, singleLine = true)
}

@Composable
private fun CheckDropdown(label: String, current: String, options: List<String>, choose: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        OutlinedButton(onClick = { open = true }, modifier = Modifier.fillMaxWidth()) {
            Text(label, Modifier.weight(1f))
            Text(current)
        }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            options.forEach { option ->
                DropdownMenuItem(text = { Text(option) }, onClick = { choose(option); open = false })
            }
        }
    }
}
