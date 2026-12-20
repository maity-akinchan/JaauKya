package com.jaaukya.app

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import com.jaaukya.app.network.AwsGatewayClient
import kotlinx.coroutines.launch

@Composable
internal fun MobileVerification(
    aws: AwsGatewayClient,
    onVerified: () -> Unit,
    onSignOut: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var phone by rememberSaveable { mutableStateOf("") }
    var code by rememberSaveable { mutableStateOf("") }
    var sent by rememberSaveable { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }

    fun submit(verify: Boolean) {
        val number = normalizeIndianPhone(phone)
        if (number == null) {
            error = "Enter a valid Indian mobile number."
            return
        }
        busy = true
        error = ""
        scope.launch {
            aws.verifyMobile(number, code.takeIf { verify }).onSuccess { verified ->
                if (verified) onVerified() else sent = true
            }.onFailure { error = it.message ?: "Couldn’t verify your mobile." }
            busy = false
        }
    }

    Box(Modifier.fillMaxSize().imePadding().padding(20.dp), contentAlignment = Alignment.Center) {
        Column(Modifier.widthIn(max = 420.dp).fillMaxWidth().verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Verify your mobile", style = MaterialTheme.typography.headlineSmall)
            Text("We’ll text you a code. People who know your number can find your profile.")
            OutlinedTextField(phone, { phone = it.take(30) }, Modifier.fillMaxWidth(),
                readOnly = sent, enabled = !busy, singleLine = true, label = { Text("Indian mobile number") },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone))
            if (sent) {
                OutlinedTextField(code, { code = it.filter { digit -> digit in '0'..'9' }.take(6) },
                    Modifier.fillMaxWidth(), enabled = !busy, singleLine = true,
                    label = { Text("Six-digit code") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number))
            }
            if (error.isNotBlank()) Text(error, color = MaterialTheme.colorScheme.error)
            Button(enabled = !busy && (!sent || code.length == 6), onClick = { submit(sent) }) {
                Text(if (busy) "Please wait…" else if (sent) "Verify and continue" else "Send SMS code")
            }
            Row {
                if (sent) {
                    TextButton(enabled = !busy, onClick = { submit(false) }) { Text("Resend code") }
                    TextButton(enabled = !busy, onClick = { sent = false; code = ""; error = "" }) { Text("Change number") }
                }
                TextButton(onClick = onSignOut) { Text("Sign out") }
            }
        }
    }
}
