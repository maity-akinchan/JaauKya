package com.jaaukya.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.text.font.FontWeight.Companion.Bold
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.math.BigDecimal

@Composable
fun PlanScreen(t: Trip, update: (Trip) -> Unit) {
    val plan = t.plan
    var edit by rememberSaveable(t.id, t.selected) { mutableStateOf("") }
    var index by rememberSaveable(t.id, t.selected) { mutableIntStateOf(0) }
    val close = { edit = "" }
    val save: (Plan) -> Unit = { update(t.withPlan(it)); close() }

    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            t.options.forEachIndexed { i, p ->
                FilterChip(
                    selected = t.selected == i,
                    onClick = { if (i == t.selected) edit = "plan" else { index = i; edit = "compare" } },
                    label = { Text(p.name, fontWeight = Bold) },
                    shape = CircleShape,
                    colors = FilterChipDefaults.filterChipColors(selectedContainerColor = Ink, selectedLabelColor = Color.White)
                )
            }
        }
        IconButton(onClick = { edit = "copy" }) {
            Icon(Icons.Rounded.AddCircle, "Add plan option", tint = Blue)
        }
    }

    Panel(onClick = { edit = "plan" }) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(plan.name, Modifier.weight(1f), fontWeight = Bold, fontSize = 20.sp, color = Ink)
            Icon(Icons.Rounded.Edit, "Edit plan", tint = Blue, modifier = Modifier.size(19.dp))
        }
        Spacer(Modifier.height(12.dp))
        PlanLine(Icons.Rounded.Hotel, plan.stay.ifBlank { "Add a stay" }, "${plan.rooms} ${if (plan.rooms == 1) "room" else "rooms"} · ${plan.nights} ${if (plan.nights == 1) "night" else "nights"}")
        PlanLine(Icons.Rounded.Landscape, plan.outing.ifBlank { "Add an outing" }, plan.backup.takeIf { it.isNotBlank() }?.let { "Backup · $it" })
        PlanLine(Icons.Rounded.DirectionsBus, plan.bus.ifBlank { "Add return travel" }, plan.departure.takeIf { it.isNotBlank() }?.let { "Leaves at $it" })
        if ((plan.shortBy ?: 0) > 0) {
            Text("Short by ${plan.shortBy} min · Finish by ${plan.latestEnd}",
                Modifier.fillMaxWidth().background(Color(0xfffff1da), RoundedCornerShape(14.dp)).padding(12.dp),
                color = Color(0xff894400), fontWeight = Bold, fontSize = 14.sp)
        }
    }

    PlanHeader("Itinerary", "Add stop") { index = -1; edit = "stop" }
    if (plan.itinerary.isEmpty()) {
        Panel(onClick = { index = -1; edit = "stop" }) { Text("＋  Add your first stop", color = Blue, fontWeight = Bold) }
    }
    plan.itinerary.withIndex().groupBy { it.value.day }.toSortedMap().forEach { (day, stops) ->
        Panel {
            Text("DAY $day", fontWeight = Bold, color = Blue, fontSize = 12.sp, letterSpacing = 1.sp)
            stops.sortedBy { it.value.time.padStart(5, '0') }.forEach { (i, stop) ->
                Row(Modifier.fillMaxWidth().clickable { index = i; edit = "stop" }.heightIn(min = 48.dp),
                    verticalAlignment = Alignment.CenterVertically) {
                    Text(stop.time, Modifier.widthIn(min = 58.dp), color = Muted, fontSize = 14.sp)
                    Box(Modifier.padding(horizontal = 10.dp).size(8.dp).background(Orange, CircleShape))
                    Text(stop.title, Modifier.weight(1f), color = Ink, fontWeight = Bold)
                    Icon(Icons.Rounded.ChevronRight, null, tint = Muted, modifier = Modifier.size(18.dp))
                }
            }
        }
    }

    PlanHeader("Trip costs", "Add cost") { index = -1; edit = "price" }
    Panel {
        PriceSummary(t)
        plan.prices.forEachIndexed { i, price ->
            HorizontalDivider(color = Ink.copy(alpha = .07f))
            Row(Modifier.fillMaxWidth().clickable { index = i; edit = "price" }.padding(vertical = 12.dp),
                verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(price.label, fontWeight = Bold, color = Ink)
                    Text(listOfNotNull(price.unit, price.date.takeIf { it.isNotBlank() }).joinToString(" · "), color = Muted, fontSize = 12.sp)
                }
                val known = t.amount(price) != null
                Text(if (known) money(price.amount!!) else "Check price", color = if (known) Ink else Color(0xff98470c), fontWeight = Bold)
            }
        }
        if (t.people.isNotEmpty()) {
            TextButton(onClick = { edit = "split" }) { Text("See everyone’s share") }
        }
    }

    when (edit) {
        "plan", "copy" -> {
            val copying = edit == "copy"
            val base = if (copying) plan.copy(name = "Option ${t.options.size + 1}") else plan
            EditPlan(base, close) { adjusted ->
                val initial = if (copying) t.copy(options = t.options + base, selected = t.options.size) else t
                update(initial.withPlan(adjusted))
                close()
            }
        }
        "stop" -> EditStop(plan, index, close, save)
        "price" -> EditPrice(t, index, close, save)
        "compare" -> {
            val alt = t.choose(index)
            val diff = alt.diff(t)
            AlertDialog(
                onDismissRequest = close,
                title = { Text("Switch to ${alt.plan.name}?") },
                text = {
                    Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("${plan.name} → ${alt.plan.name}", color = Muted)
                        Text("${t.cost.perHead()} → ${alt.cost.perHead()} each", fontWeight = Bold, color = Blue)
                        if (alt.cost.missing.isNotEmpty()) Text("Pending · ${alt.cost.missing.joinToString()}")
                        Text(listOf(alt.plan.stay, alt.plan.bus, alt.plan.departure).filter(String::isNotBlank).joinToString(" · "))
                        listOf("Changed" to diff.changed, "Check again" to diff.again, "Still applies" to diff.still).forEach { (label, lines) ->
                            if (lines.isNotEmpty()) {
                                Text(label, fontWeight = Bold, color = Ink)
                                lines.forEach { Text("•  $it") }
                            }
                        }
                    }
                },
                confirmButton = { Button(onClick = { update(alt); close() }) { Text("Use plan") } },
                dismissButton = { TextButton(onClick = close) { Text("Keep current") } }
            )
        }
        "split" -> AlertDialog(
            onDismissRequest = close,
            title = { Text("Shared costs") },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState())) {
                    PriceSummary(t)
                    t.cost.shares.forEachIndexed { i, share ->
                        Row(Modifier.padding(vertical = 8.dp)) {
                            Text(t.people[i].name, Modifier.weight(1f))
                            Text(money(share), fontWeight = Bold)
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = close) { Text("Done") } }
        )
    }
}

private fun Cost.perHead() = shares.firstOrNull()?.let { money(it) + if (missing.isEmpty()) "" else "+" } ?: "—"

@Composable
private fun PriceSummary(trip: Trip) {
    val c = trip.cost
    Text("${c.perHead()} each", fontSize = 24.sp, fontWeight = Bold, color = Blue)
    Text("${money(c.total)} subtotal · ${trip.people.size} travelers", color = Muted, fontSize = 14.sp)
    if (c.missing.isNotEmpty()) Text("Pending · ${c.missing.joinToString()}", fontSize = 13.sp, color = Color(0xff98470c))
    if (trip.budget > 0 && (c.shares.maxOrNull() ?: 0) > trip.budget) Text("Above ${money(trip.budget)} target", color = MaterialTheme.colorScheme.error)
    Spacer(Modifier.height(12.dp))
}

@Composable
private fun PlanHeader(title: String, action: String, onAdd: () -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(title, Modifier.weight(1f), fontWeight = Bold, color = Ink, fontSize = 20.sp)
        TextButton(onClick = onAdd) { Text("+ $action", color = Blue, fontWeight = Bold) }
    }
}

@Composable
private fun PlanLine(icon: ImageVector, title: String, subtitle: String?) {
    Row(Modifier.fillMaxWidth().padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(icon, null, Modifier.background(Blue.copy(alpha = .08f), CircleShape).padding(10.dp).size(20.dp), tint = Blue)
        Column(Modifier.padding(start = 12.dp)) {
            Text(title, color = Ink, fontWeight = Bold)
            if (!subtitle.isNullOrBlank()) Text(subtitle, fontSize = 13.sp, color = Muted)
        }
    }
}

private fun String.validClock() = matches(Regex("([01]?[0-9]|2[0-3]):[0-5][0-9]"))

@Composable
private fun PlanInput(label: String, value: String, modifier: Modifier = Modifier, keyboard: KeyboardType = KeyboardType.Text, onChange: (String) -> Unit) {
    OutlinedTextField(value, onChange, modifier.fillMaxWidth(), label = { Text(label) },
        singleLine = true, shape = RoundedCornerShape(16.dp), keyboardOptions = KeyboardOptions(keyboardType = keyboard))
}

@Composable
private fun EditPlan(p: Plan, close: () -> Unit, save: (Plan) -> Unit) {
    var name by rememberSaveable { mutableStateOf(p.name) }
    var stay by rememberSaveable { mutableStateOf(p.stay) }
    var rooms by rememberSaveable { mutableStateOf(p.rooms.toString()) }
    var nights by rememberSaveable { mutableStateOf(p.nights.toString()) }
    var outing by rememberSaveable { mutableStateOf(p.outing) }
    var backup by rememberSaveable { mutableStateOf(p.backup) }
    var bus by rememberSaveable { mutableStateOf(p.bus) }
    var departure by rememberSaveable { mutableStateOf(p.departure) }
    var end by rememberSaveable { mutableStateOf(p.end) }
    var transfer by rememberSaveable { mutableStateOf(p.transfer.toString()) }
    var buffer by rememberSaveable { mutableStateOf(p.buffer.toString()) }
    var error by rememberSaveable { mutableStateOf("") }
    Editor("Plan details", close, {
        error = when {
            name.isBlank() -> "Give this option a name."
            rooms.toIntOrNull() !in 1..999 || nights.toIntOrNull() !in 1..999 -> "Enter 1–999 rooms and nights."
            listOf(end, departure).any { it.isNotBlank() && !it.validClock() } -> "Use 24-hour times, e.g. 16:30."
            transfer.toIntOrNull() !in 0..720 || buffer.toIntOrNull() !in 0..720 -> "Allow 0–720 minutes for each."
            else -> ""
        }
        if (error.isEmpty()) {
            save(p.copy(name = name.trim(), stay = stay.trim(), rooms = rooms.toInt(), nights = nights.toInt(),
                outing = outing.trim(), backup = backup.trim(), bus = bus.trim(), departure = departure.trim(),
                end = end.trim(), transfer = transfer.toInt(), buffer = buffer.toInt()))
        }
    }) {
        PlanInput("Option name", name) { name = it }
        PlanInput("Stay", stay) { stay = it }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            PlanInput("Rooms", rooms, Modifier.weight(1f), KeyboardType.Number) { rooms = it }
            PlanInput("Nights", nights, Modifier.weight(1f), KeyboardType.Number) { nights = it }
        }
        PlanInput("Outing", outing) { outing = it }
        PlanInput("Backup idea", backup) { backup = it }
        PlanInput("Return service", bus) { bus = it }
        PlanInput("Departs · HH:mm", departure) { departure = it }
        PlanInput("Last activity ends · HH:mm", end) { end = it }
        PlanInput("Transfer · min", transfer, keyboard = KeyboardType.Number) { transfer = it }
        PlanInput("Extra time · min", buffer, keyboard = KeyboardType.Number) { buffer = it }
        if (error.isNotEmpty()) Text(error, color = MaterialTheme.colorScheme.error)
    }
}

@Composable
private fun EditStop(p: Plan, index: Int, close: () -> Unit, save: (Plan) -> Unit) {
    val stop = p.itinerary.getOrNull(index)
    var name by rememberSaveable { mutableStateOf(stop?.title.orEmpty()) }
    var day by rememberSaveable { mutableStateOf((stop?.day ?: 1).toString()) }
    var time by rememberSaveable { mutableStateOf(stop?.time.orEmpty()) }
    var error by rememberSaveable { mutableStateOf(false) }
    Editor(if (stop == null) "Add stop" else "Edit stop", close, {
        error = name.isBlank() || day.toIntOrNull() !in 1..365 || !time.validClock()
        if (!error) {
            val entry = Stop(day.toInt(), time.padStart(5, '0'), name.trim())
            val stops = p.itinerary.toMutableList()
            if (stop != null) stops[index] = entry else stops.add(entry)
            save(p.copy(itinerary = stops.sortedWith(compareBy<Stop> { it.day }.thenBy { it.time })))
        }
    }) {
        PlanInput("Activity", name) { name = it }
        PlanInput("Day number", day, keyboard = KeyboardType.Number) { day = it }
        PlanInput("Time · HH:mm", time) { time = it }
        if (error) Text("Add a title, day (1–365) and 24-hour time.", color = MaterialTheme.colorScheme.error)
        if (stop != null) TextButton(onClick = { save(p.copy(itinerary = p.itinerary.filterIndexed { i, _ -> i != index })) }) {
            Text("Remove stop", color = MaterialTheme.colorScheme.error)
        }
    }
}

@Composable
private fun PricePicker(value: String, choices: List<String>, select: (String) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        OutlinedButton(onClick = { expanded = true }) {
            Text(value)
            Icon(Icons.Rounded.ArrowDropDown, null)
        }
        DropdownMenu(expanded, onDismissRequest = { expanded = false }) {
            choices.forEach { item ->
                DropdownMenuItem(text = { Text(item) }, onClick = { select(item); expanded = false })
            }
        }
    }
}

@Composable
private fun EditPrice(t: Trip, index: Int, close: () -> Unit, save: (Plan) -> Unit) {
    val p = t.plan
    val quote = p.prices.getOrNull(index)
    val stale = quote?.amount != null && t.amount(quote) == null
    var label by rememberSaveable { mutableStateOf(quote?.label.orEmpty()) }
    var amount by rememberSaveable { mutableStateOf(if (stale) "" else quote?.amount?.let { BigDecimal.valueOf(it, 2).toPlainString() }.orEmpty()) }
    var unit by rememberSaveable { mutableStateOf(quote?.unit ?: priceUnits.first()) }
    var item by rememberSaveable { mutableStateOf(quote?.item ?: "Other") }
    var date by rememberSaveable { mutableStateOf(if (stale) "" else quote?.date.orEmpty()) }
    var source by rememberSaveable { mutableStateOf(if (stale) "" else quote?.link.orEmpty()) }
    var error by rememberSaveable { mutableStateOf(false) }
    Editor(if (quote == null) "Add cost" else "Edit cost", close, {
        val valid = amount.isBlank() || amount.matches(Regex("[0-9]{1,9}([.][0-9]{1,2})?"))
        error = label.isBlank() || !valid
        if (!error) {
            val paise = amount.takeUnless { it.isBlank() }?.toBigDecimal()?.movePointRight(2)?.longValueExact()
            val replacement = Price(label.trim(), paise, unit, date.trim(), source.trim(), item,
                party = if (item == "Stay") t.people.size else 0)
            val prices = p.prices.toMutableList()
            if (quote == null) prices.add(replacement) else prices[index] = replacement
            save(p.copy(prices = prices))
        }
    }) {
        if (stale) Text("Plan changed · Enter a fresh quote", color = Color(0xff98470c))
        PlanInput("Name", label) { label = it }
        PlanInput("₹ · blank if unknown", amount, keyboard = KeyboardType.Decimal) { amount = it }
        PricePicker(unit, priceUnits) { unit = it }
        Text("Linked to", color = Muted)
        PricePicker(item, listOf("Other", "Stay", "Return", "Outing")) { item = it }
        PlanInput("Quote date · optional", date) { date = it }
        PlanInput("Source or link · private", source) { source = it }
        if (error) Text("Enter a name and a valid rupee amount.", color = MaterialTheme.colorScheme.error)
        if (quote != null) TextButton(onClick = { save(p.copy(prices = p.prices.filterIndexed { i, _ -> i != index })) }) {
            Text("Remove cost", color = MaterialTheme.colorScheme.error)
        }
    }
}
