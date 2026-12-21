package com.jaaukya.app

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalWindowInfo
import androidx.compose.ui.unit.dp
import com.jaaukya.app.network.AwsGatewayClient
import kotlinx.coroutines.launch
import kotlinx.serialization.Serializable

@Serializable internal data class CircleRequest(val id: String, val peer: String, val name: String, val incoming: Boolean)
@Serializable internal data class CircleNotice(val id: String, val text: String)
@Serializable internal data class CircleMatch(val userSub: String, val displayName: String)
@Serializable internal data class CircleActivity(
    val handle: String? = null,
    val requests: List<CircleRequest> = emptyList(),
    val alerts: List<CircleNotice> = emptyList(),
    val matches: List<CircleMatch> = emptyList(),
)

@Composable
internal fun CircleInbox(aws: AwsGatewayClient, onConnected: () -> Unit) {
    var data by remember { mutableStateOf(CircleActivity()) }
    var query by remember { mutableStateOf("") }
    var handle by remember { mutableStateOf("") }
    var match by remember { mutableStateOf<CircleMatch?>(null) }
    var notice by remember { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var loaded by remember { mutableStateOf(false) }
    var expanded by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    suspend fun reload() {
        aws.circleActivity("list").onSuccess { data = it; loaded = true }
            .onFailure { notice = "Couldn’t refresh My Circle." }
    }
    val focused = LocalWindowInfo.current.isWindowFocused
    LaunchedEffect(focused) { if (focused && !busy) reload() }
    fun act(action: String, vararg fields: Pair<String,String>) {
        if (busy) return
        busy = true
        notice = ""
        scope.launch {
            try {
                aws.circleActivity(action, mapOf(*fields)).onSuccess {
                    when (action) {
                        "find" -> {
                            match = it.matches.firstOrNull()
                            if (match == null) notice = "No matching account."
                        }
                        "accept" -> onConnected()
                        "send" -> { match = null; query = ""; notice = "Request sent" }
                    }
                    if (action != "find") reload()
                }.onFailure { notice = it.message ?: "Try again." }
            } finally { busy = false }
        }
    }
    if (loaded && data.handle == null) {
        OutlinedTextField(handle, { handle = it.lowercase().take(24) }, Modifier.fillMaxWidth(),
            label = { Text("Choose a permanent username") }, singleLine = true)
        TextButton(onClick = { act("claim", "handle" to handle) },
            enabled = !busy && handle.matches(Regex("[a-z][a-z0-9_]{3,23}"))) { Text("Claim username") }
    } else data.handle?.let { Text("@$it") }
    OutlinedTextField(query, { query = it.take(32); match = null; notice = "" }, Modifier.fillMaxWidth(),
        enabled = !busy, label = { Text("Mobile number or @username") }, singleLine = true)
    val phone = normalizeIndianPhone(query)
    val lookup = phone?.let { hashIndianPhone(it) } ?: query.trim().removePrefix("@").lowercase()
    TextButton(enabled = !busy && query.isNotBlank(), onClick = {
        val person = match
        when {
            person != null -> act("send", "lookup" to lookup, "target" to person.userSub)
            phone == null -> act("find", "handle" to lookup)
            else -> {
                busy = true
                scope.launch {
                    aws.matchContacts(listOf(lookup)).onSuccess { list ->
                        match = list.firstOrNull()?.let { CircleMatch(it.userSub,it.displayName) }
                        notice = if (match == null) "No matching account." else ""
                    }.onFailure { notice = "Lookup failed" }
                    busy = false
                }
            }
        }
    }) { Text(match?.let { "Send request to ${it.displayName}" } ?: "Find person") }
    if (notice.isNotEmpty()) Text(notice, style = MaterialTheme.typography.bodySmall)
    data.requests.sortedByDescending { it.incoming }.forEach { req ->
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(req.name + if (req.incoming) " · Received" else " · Sent", Modifier.weight(1f))
            val actions = if (req.incoming) listOf("accept","decline") else listOf("cancel")
            actions.forEach { action ->
                TextButton(enabled = !busy, onClick = { act(action,"id" to req.id,"peer" to req.peer) }) {
                    Text(action.replaceFirstChar { it.uppercase() })
                }
            }
        }
    }
    Row {
        TextButton(onClick = { expanded = !expanded }) { Text("Updates (${data.alerts.size})") }
        TextButton(enabled = !busy, onClick = { act("list") }) { Text("Refresh") }
    }
    if (expanded) data.alerts.forEach { alert ->
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text(alert.text, Modifier.weight(1f))
            TextButton(enabled = !busy, onClick = { act("dismiss","id" to alert.id) }) { Text("Dismiss") }
        }
    }
}
