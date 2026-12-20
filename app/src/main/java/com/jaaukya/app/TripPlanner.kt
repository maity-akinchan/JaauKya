package com.jaaukya.app

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.Canvas
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ArrowBack
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.jaaukya.app.network.AwsGatewayClient
import com.jaaukya.app.network.LocationSearchPlace
import com.jaaukya.app.ui.*
import kotlinx.coroutines.launch

private val STEP_TITLES = listOf("Route", "Stops", "Review")

private fun mapsLink(lat: Double, lng: Double, label: String) =
    "https://maps.google.com/?q=${Uri.encode("$label@$lat,$lng")}"

private fun nextTime(last: String?): String {
    val m = Regex("""(\d{1,2}):(\d{2})""").matchEntire(last.orEmpty().trim()) ?: return "09:00"
    val h = (m.groupValues[1].toInt() + 2).coerceAtMost(23)
    return "%02d:%s".format(h, m.groupValues[2])
}

/** Full-screen step-by-step trip planner: Route → Stops (map, reorder, cost) → Review (options). */
@Composable
internal fun TripPlannerDialog(
    trip: Trip,
    aws: AwsGatewayClient?,
    onUpdate: (Trip) -> Unit,
    onClose: () -> Unit,
) {
    var step by rememberSaveable(trip.id) { mutableIntStateOf(0) }
    Dialog(
        onDismissRequest = onClose,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false),
    ) {
        Surface(Modifier.fillMaxSize(), color = JaauKyaColors.Canvas) {
            Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().imePadding()) {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    IconButton(onClick = onClose) {
                        Icon(Icons.AutoMirrored.Rounded.ArrowBack, "Close planner", tint = JaauKyaColors.Charcoal)
                    }
                    Column(Modifier.weight(1f)) {
                        Text("Plan your trip", fontWeight = FontWeight.ExtraBold, fontSize = 20.sp, color = JaauKyaColors.Charcoal)
                        Text(trip.title, fontSize = 12.sp, color = JaauKyaColors.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
                Stepper(step) { step = it }
                Column(
                    Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 8.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    when (step) {
                        0 -> RouteStep(trip, aws, onUpdate)
                        1 -> StopsStep(trip, aws, onUpdate)
                        else -> ReviewStep(trip, onUpdate)
                    }
                }
                Row(
                    Modifier.fillMaxWidth().background(JaauKyaColors.SurfaceWhite).padding(horizontal = 20.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    if (step > 0) CoralPillButton("Back", { step -= 1 }, Modifier.weight(1f), soft = true)
                    CoralPillButton(
                        text = if (step == STEP_TITLES.lastIndex) "Done" else "Next: ${STEP_TITLES[step + 1]}",
                        onClick = { if (step == STEP_TITLES.lastIndex) onClose() else step += 1 },
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }
    }
}

@Composable
private fun Stepper(current: Int, onSelect: (Int) -> Unit) {
    Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        STEP_TITLES.forEachIndexed { i, title ->
            val done = i < current
            val active = i == current
            Column(
                Modifier.clip(RoundedCornerShape(12.dp)).clickable { onSelect(i) }.padding(4.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Box(
                    Modifier.size(30.dp).background(
                        when { active -> JaauKyaColors.Coral; done -> JaauKyaColors.Charcoal; else -> JaauKyaColors.Divider },
                        CircleShape,
                    ),
                    contentAlignment = Alignment.Center,
                ) {
                    if (done) Icon(Icons.Rounded.Check, null, tint = Color.White, modifier = Modifier.size(16.dp))
                    else Text("${i + 1}", color = if (active) Color.White else JaauKyaColors.Muted, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                }
                Text(title, fontSize = 11.sp, fontWeight = if (active) FontWeight.ExtraBold else FontWeight.Medium, color = JaauKyaColors.Charcoal)
            }
            if (i < STEP_TITLES.lastIndex) {
                Box(
                    Modifier.weight(1f).padding(horizontal = 6.dp).height(2.dp)
                        .background(if (done) JaauKyaColors.Charcoal else JaauKyaColors.Divider),
                )
            }
        }
    }
}

/** Search box backed by AWS Location search; calls [onPick] with the chosen place. */
@Composable
private fun PlaceSearch(
    label: String,
    trip: Trip,
    aws: AwsGatewayClient?,
    initial: String = "",
    clearOnPick: Boolean = false,
    onPick: (LocationSearchPlace) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var query by remember { mutableStateOf(initial) }
    var results by remember { mutableStateOf<List<LocationSearchPlace>>(emptyList()) }
    var busy by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf("") }
    fun search() {
        if (aws == null || busy) return
        busy = true; notice = ""
        scope.launch {
            aws.searchLocationPlaces(query, trip.regionCode)
                .onSuccess { results = it; if (it.isEmpty()) notice = "No places found." }
                .onFailure { notice = it.message ?: "Search failed." }
            busy = false
        }
    }
    OutlinedTextField(
        value = query,
        onValueChange = { query = it },
        label = { Text(label) },
        singleLine = true,
        shape = RoundedCornerShape(18.dp),
        modifier = Modifier.fillMaxWidth(),
        trailingIcon = {
            IconButton(onClick = ::search, enabled = aws != null && query.trim().length >= 2) {
                if (busy) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                else Icon(Icons.Rounded.Search, "Search places")
            }
        },
        keyboardOptions = KeyboardOptions(imeAction = androidx.compose.ui.text.input.ImeAction.Search),
        keyboardActions = androidx.compose.foundation.text.KeyboardActions(onSearch = { search() }),
    )
    if (notice.isNotBlank()) Text(notice, fontSize = 12.sp, color = JaauKyaColors.StatusAmber)
    results.take(6).forEach { p ->
        Row(
            Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp)).background(JaauKyaColors.SurfaceWhite)
                .clickable {
                    onPick(p)
                    results = emptyList()
                    query = if (clearOnPick) "" else p.name
                }.padding(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Icon(Icons.Rounded.Place, null, tint = JaauKyaColors.Coral)
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(p.name, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = JaauKyaColors.Charcoal, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(listOf(p.city, p.address).filter { it.isNotBlank() }.joinToString(" · "), fontSize = 11.sp, color = JaauKyaColors.Muted, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Icon(Icons.Rounded.Add, "Add", tint = JaauKyaColors.CoralDeep)
        }
    }
}

@Composable
private fun RouteStep(trip: Trip, aws: AwsGatewayClient?, onUpdate: (Trip) -> Unit) {
    StepHeading("Where are you going?", "Search and pin your start and destination on the map.")
    Panel {
        Text("Starting from", fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
        Spacer(Modifier.height(6.dp))
        PlaceSearch("Search start", trip, aws, initial = trip.origin) {
            onUpdate(trip.copy(origin = it.name, originCoords = GeoCoords(it.latitude, it.longitude)))
        }
        if (trip.originCoords != null) PinnedNote(trip.origin)
    }
    Panel {
        Text("Destination", fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
        Spacer(Modifier.height(6.dp))
        PlaceSearch("Search destination", trip, aws, initial = trip.destination) {
            onUpdate(trip.copy(destination = it.name, destinationCoords = GeoCoords(it.latitude, it.longitude)))
        }
        if (trip.destinationCoords != null) PinnedNote(trip.destination)
    }
    RoutePreview(trip, trip.plan.itinerary)
}

@Composable
private fun PinnedNote(name: String) {
    Row(Modifier.padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(Icons.Rounded.CheckCircle, null, tint = JaauKyaColors.StatusGreen, modifier = Modifier.size(16.dp))
        Spacer(Modifier.width(6.dp))
        Text("Pinned: $name", fontSize = 12.sp, color = JaauKyaColors.StatusGreen, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun StepHeading(title: String, sub: String) {
    Column {
        Text(title, fontWeight = FontWeight.ExtraBold, fontSize = 22.sp, color = JaauKyaColors.Charcoal)
        Text(sub, fontSize = 13.sp, color = JaauKyaColors.Muted)
    }
}

@Composable
private fun StopsStep(trip: Trip, aws: AwsGatewayClient?, onUpdate: (Trip) -> Unit) {
    val plan = trip.plan
    var day by rememberSaveable(trip.id, trip.selected) { mutableIntStateOf(1) }
    val maxDay = maxOf(plan.itinerary.maxOfOrNull { it.day } ?: 1, day, plan.nights + 1)
    val dayStops = plan.itinerary.withIndex().filter { it.value.day == day }
    var mode by rememberSaveable { mutableStateOf("drive") }
    fun save(items: List<Stop>) = onUpdate(trip.withPlan(plan.copy(itinerary = items)))

    StepHeading("Add stops one by one", "Search a place, add it to the day, then reorder or remove as needed.")
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        (1..maxDay).forEach { d ->
            DarkFilterPill("Day $d · ${plan.itinerary.count { it.day == d }}", day == d, { day = d })
        }
        DarkFilterPill("＋ Day", false, { day = maxDay + 1 })
    }
    RoutePreview(trip, dayStops.map { it.value })

    Panel {
        Text("Add a stop to Day $day", fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
        Spacer(Modifier.height(6.dp))
        PlaceSearch("Search a place or attraction", trip, aws, clearOnPick = true) { p ->
            val stop = Stop(
                day = day,
                time = nextTime(dayStops.lastOrNull()?.value?.time),
                title = p.name,
                mapUrl = p.mapUrl.ifBlank { mapsLink(p.latitude, p.longitude, p.name) },
                latitude = p.latitude,
                longitude = p.longitude,
                placeId = p.placeId,
                category = p.category,
            )
            // insert after the last stop of this day to preserve step order
            val at = dayStops.lastOrNull()?.index?.plus(1) ?: plan.itinerary.indexOfLast { it.day < day } + 1
            save(plan.itinerary.toMutableList().apply { add(at, stop) })
        }
    }

    if (dayStops.isEmpty()) {
        Text("No stops yet for Day $day.", fontSize = 13.sp, color = JaauKyaColors.Muted)
    }
    if (dayStops.size > 1) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Travel between stops", fontSize = 12.sp, color = JaauKyaColors.Muted)
            DarkFilterPill("Drive", mode == "drive", { mode = "drive" })
            DarkFilterPill("Walk", mode == "walk", { mode = "walk" })
        }
    }
    dayStops.forEachIndexed { pos, (idx, stop) ->
        if (pos > 0) LegInfo(aws, dayStops[pos - 1].value, stop, mode)
        StopCard(
            number = pos + 1,
            stop = stop,
            canUp = pos > 0,
            canDown = pos < dayStops.lastIndex,
            onMove = { dir ->
                val j = dayStops[pos + dir].index
                val list = plan.itinerary.toMutableList()
                val a = list[idx]; val b = list[j]
                list[idx] = b.copy(time = a.time)
                list[j] = a.copy(time = b.time)
                save(list)
            },
            onRemove = { save(plan.itinerary.filterIndexed { i, _ -> i != idx }) },
            onChange = { save(plan.itinerary.toMutableList().apply { set(idx, it) }) },
        )
    }
}

@Composable
private fun StopCard(
    number: Int,
    stop: Stop,
    canUp: Boolean,
    canDown: Boolean,
    onMove: (Int) -> Unit,
    onRemove: () -> Unit,
    onChange: (Stop) -> Unit,
) {
    var time by remember(stop.time) { mutableStateOf(stop.time) }
    var cost by remember(stop.cost) { mutableStateOf(stop.cost?.let { (it / 100).toString() }.orEmpty()) }
    Panel(padding = 14.dp) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(Modifier.size(28.dp).background(JaauKyaColors.Coral, CircleShape), contentAlignment = Alignment.Center) {
                Text("$number", color = Color.White, fontWeight = FontWeight.Bold, fontSize = 13.sp)
            }
            Spacer(Modifier.width(10.dp))
            Column(Modifier.weight(1f)) {
                Text(stop.title, fontWeight = FontWeight.ExtraBold, fontSize = 15.sp, color = JaauKyaColors.Charcoal, maxLines = 2, overflow = TextOverflow.Ellipsis)
                if (stop.latitude == null) Text("Not pinned on map", fontSize = 11.sp, color = JaauKyaColors.StatusAmber)
            }
            IconButton(onClick = { onMove(-1) }, enabled = canUp, modifier = Modifier.size(34.dp)) { Icon(Icons.Rounded.KeyboardArrowUp, "Move up") }
            IconButton(onClick = { onMove(1) }, enabled = canDown, modifier = Modifier.size(34.dp)) { Icon(Icons.Rounded.KeyboardArrowDown, "Move down") }
            IconButton(onClick = onRemove, modifier = Modifier.size(34.dp)) { Icon(Icons.Rounded.Delete, "Remove stop", tint = JaauKyaColors.StatusRed) }
        }
        Spacer(Modifier.height(8.dp))
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(
                value = time,
                onValueChange = {
                    time = it.take(5)
                    if (Regex("([01]?[0-9]|2[0-3]):[0-5][0-9]").matches(time)) onChange(stop.copy(time = time.padStart(5, '0')))
                },
                label = { Text("Time") }, singleLine = true, shape = RoundedCornerShape(14.dp), modifier = Modifier.weight(1f),
            )
            OutlinedTextField(
                value = cost,
                onValueChange = { v ->
                    cost = v.filter(Char::isDigit).take(9)
                    onChange(stop.copy(cost = cost.toLongOrNull()?.times(100)))
                },
                label = { Text("Cost ₹ (optional)") }, singleLine = true, shape = RoundedCornerShape(14.dp),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), modifier = Modifier.weight(1.3f),
            )
        }
    }
}

@Composable
private fun ReviewStep(trip: Trip, onUpdate: (Trip) -> Unit) {
    val context = LocalContext.current
    val plan = trip.plan
    StepHeading("Review & options", "Compare different versions of your plan.")
    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        trip.options.forEachIndexed { i, p -> DarkFilterPill(p.name, trip.selected == i, { onUpdate(trip.choose(i)) }) }
        CircleIconButton(Icons.Rounded.Add, "Add option", {
            val copy = plan.copy(name = "Option ${trip.options.size + 1}")
            onUpdate(trip.copy(options = trip.options + copy, selected = trip.options.size))
        }, containerColor = JaauKyaColors.CoralSoft)
    }
    if (trip.options.size > 1) {
        TextButton(onClick = {
            val opts = trip.options.filterIndexed { i, _ -> i != trip.selected }
            onUpdate(trip.copy(options = opts, selected = trip.selected.coerceAtMost(opts.lastIndex)))
        }) { Text("Remove ${plan.name}", color = JaauKyaColors.StatusRed) }
    }
    RoutePreview(trip, plan.itinerary)
    val total = plan.itinerary.sumOf { it.cost ?: 0L }
    plan.itinerary.groupBy { it.day }.toSortedMap().forEach { (d, stops) ->
        Panel(padding = 14.dp) {
            Text("DAY $d", fontWeight = FontWeight.ExtraBold, fontSize = 12.sp, color = JaauKyaColors.CoralDeep)
            stops.forEachIndexed { i, s ->
                Row(Modifier.padding(top = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text("${i + 1}.", Modifier.width(24.dp), color = JaauKyaColors.Muted, fontSize = 13.sp)
                    Column(Modifier.weight(1f)) {
                        Text(s.title, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = JaauKyaColors.Charcoal)
                        Text(s.time, fontSize = 11.sp, color = JaauKyaColors.Muted)
                    }
                    Text(s.cost?.let { money(it) } ?: "—", fontWeight = FontWeight.ExtraBold, fontSize = 13.sp, color = JaauKyaColors.Charcoal)
                }
            }
        }
    }
    if (plan.itinerary.isEmpty()) Text("No stops added yet. Go back to the Stops step.", color = JaauKyaColors.Muted, fontSize = 13.sp)
    Panel(containerColor = JaauKyaColors.PastelSky) {
        Text("Stops estimate", fontSize = 12.sp, color = JaauKyaColors.Muted)
        Text(money(total), fontWeight = FontWeight.ExtraBold, fontSize = 22.sp, color = JaauKyaColors.Charcoal)
        Text("Entered costs for ${plan.name}; add formal quotes under Quoted costs.", fontSize = 11.sp, color = JaauKyaColors.Muted)
    }
    val pins = plan.itinerary.filter { it.latitude != null && it.longitude != null }
    if (pins.isNotEmpty()) {
        CoralPillButton("Open route in Google Maps", {
            val pts = listOfNotNull(trip.originCoords?.let { "${it.lat},${it.lng}" }) +
                pins.map { "${it.latitude},${it.longitude}" } +
                listOfNotNull(trip.destinationCoords?.let { "${it.lat},${it.lng}" })
            val url = "https://www.google.com/maps/dir/" + pts.joinToString("/")
            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
        }, Modifier.fillMaxWidth(), leadingIcon = Icons.Rounded.Map)
    }
}

/** Lightweight offline route map: pinned origin, stops (numbered) and destination connected in order. */
@Composable
private fun RoutePreview(trip: Trip, stops: List<Stop>) {
    data class Pt(val c: GeoCoords, val label: String, val color: Color)
    val pts = buildList {
        trip.originCoords?.let { add(Pt(it, "S", JaauKyaColors.StatusGreen)) }
        stops.forEachIndexed { i, s -> if (s.latitude != null && s.longitude != null) add(Pt(GeoCoords(s.latitude, s.longitude), "${i + 1}", JaauKyaColors.Coral)) }
        trip.destinationCoords?.let { add(Pt(it, "D", JaauKyaColors.Charcoal)) }
    }
    Box(
        Modifier.fillMaxWidth().height(190.dp).clip(RoundedCornerShape(22.dp)).background(JaauKyaColors.PastelMint),
        contentAlignment = Alignment.Center,
    ) {
        if (pts.isEmpty()) {
            Text("Pinned places will appear on this route map", fontSize = 12.sp, color = JaauKyaColors.Muted)
        } else {
            val line = JaauKyaColors.Charcoal
            Canvas(Modifier.fillMaxSize().padding(24.dp)) {
                val minLat = pts.minOf { it.c.lat }; val maxLat = pts.maxOf { it.c.lat }
                val minLng = pts.minOf { it.c.lng }; val maxLng = pts.maxOf { it.c.lng }
                val dLat = (maxLat - minLat).coerceAtLeast(0.002); val dLng = (maxLng - minLng).coerceAtLeast(0.002)
                fun pos(c: GeoCoords) = Offset(
                    ((c.lng - minLng) / dLng * size.width).toFloat(),
                    (size.height - (c.lat - minLat) / dLat * size.height).toFloat(),
                )
                for (i in 1 until pts.size) drawLine(line.copy(alpha = 0.5f), pos(pts[i - 1].c), pos(pts[i].c), strokeWidth = 4f)
                val paint = android.graphics.Paint().apply {
                    color = android.graphics.Color.WHITE; textSize = 26f; isFakeBoldText = true; textAlign = android.graphics.Paint.Align.CENTER
                }
                pts.forEach { p ->
                    val o = pos(p.c)
                    drawCircle(p.color, 22f, o)
                    drawCircle(Color.White, 22f, o, style = Stroke(3f))
                    drawIntoCanvas { it.nativeCanvas.drawText(p.label, o.x, o.y + 9f, paint) }
                }
            }
        }
    }
}

/** Distance & ETA between two consecutive stops, via the AWS Location route estimate API. */
@Composable
private fun LegInfo(aws: AwsGatewayClient?, from: Stop, to: Stop, mode: String) {
    val a = from.latitude?.let { la -> from.longitude?.let { GeoCoords(la, it) } }
    val b = to.latitude?.let { la -> to.longitude?.let { GeoCoords(la, it) } }
    if (aws == null || a == null || b == null) return
    var text by remember(a, b, mode) { mutableStateOf("Calculating route…") }
    var exact by remember(a, b, mode) { mutableStateOf(false) }
    LaunchedEffect(a, b, mode) {
        aws.estimateRoute(a, b, mode)
            .onSuccess { text = "${it.distanceKm} km · ${it.etaLabel}"; exact = it.basis == "location_route" }
            .onFailure { text = "Route unavailable" }
    }
    Row(Modifier.fillMaxWidth().padding(start = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Icon(if (mode == "walk") Icons.Rounded.DirectionsWalk else Icons.Rounded.DirectionsCar, null, tint = JaauKyaColors.Muted, modifier = Modifier.size(16.dp))
        Spacer(Modifier.width(6.dp))
        Text(text + if (exact) "" else " (est.)", fontSize = 12.sp, color = JaauKyaColors.Muted, fontWeight = FontWeight.SemiBold)
    }
}
