package com.jaaukya.app

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jaaukya.app.network.AwsGatewayClient
import com.jaaukya.app.network.AwsSession
import com.jaaukya.app.ui.*
import kotlinx.coroutines.launch

@Composable
fun AccountAuthDialog(
    aws: AwsGatewayClient,
    session: AwsSession?,
    defaultDisplayName: String = "",
    onDismiss: () -> Unit,
    onSignedIn: (AwsSession) -> Unit,
    onSignOut: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    // Modes: "signin", "signup", "confirm"
    var mode by rememberSaveable { mutableStateOf("signin") }
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var displayName by rememberSaveable { mutableStateOf(defaultDisplayName) }
    var confirmationCode by rememberSaveable { mutableStateOf("") }
    var notice by rememberSaveable { mutableStateOf("") }
    var error by rememberSaveable { mutableStateOf("") }
    var busy by rememberSaveable { mutableStateOf(false) }

    val title = when {
        session != null -> "Account"
        mode == "signup" -> "Create account"
        mode == "confirm" -> "Verify email"
        else -> "Sign in to Jaau Kya?"
    }
    val confirmLabel = when {
        session != null -> "Sign out"
        !aws.isConfigured -> "Done"
        mode == "signup" -> "Create account"
        mode == "confirm" -> "Verify"
        else -> "Sign in"
    }

    Editor(
        title = title,
        onDismiss = onDismiss,
        confirmLabel = confirmLabel,
        onSave = {
            if (busy) return@Editor
            if (session != null) {
                onSignOut()
            } else if (!aws.isConfigured) {
                onDismiss()
            } else {
                busy = true
                error = ""
                notice = ""
                scope.launch {
                    when (mode) {
                        "signin" -> {
                            aws.signInCognito(email, password)
                                .onSuccess { onSignedIn(it) }
                                .onFailure {
                                    val msg = it.message ?: "Unable to sign in. Please check your email and password."
                                    if (msg.contains("verify your email", ignoreCase = true)) {
                                        mode = "confirm"
                                        notice = msg
                                    } else {
                                        error = msg
                                    }
                                }
                        }
                        "signup" -> {
                            if (displayName.isBlank() || email.isBlank() || password.length < 8) {
                                error = "Enter your name, email, and an 8+ character password."
                            } else {
                                aws.signUpCognito(email, password, displayName)
                                    .onSuccess { confirmed ->
                                        if (confirmed) {
                                            aws.signInCognito(email, password)
                                                .onSuccess { onSignedIn(it) }
                                                .onFailure {
                                                    mode = "signin"
                                                    notice = "Account created! Sign in with your email and password."
                                                }
                                        } else {
                                            mode = "confirm"
                                            notice = "We sent a verification code to ${email.trim()}."
                                        }
                                    }
                                    .onFailure {
                                        error = it.message ?: "Unable to create your account right now. Please try again."
                                    }
                            }
                        }
                        "confirm" -> {
                            aws.confirmSignUpCognito(email, confirmationCode)
                                .onSuccess {
                                    aws.signInCognito(email, password)
                                        .onSuccess { onSignedIn(it) }
                                        .onFailure {
                                            mode = "signin"
                                            notice = "Email verified! You can sign in now."
                                        }
                                }
                                .onFailure {
                                    error = it.message ?: "Verification code didn't match or expired."
                                }
                        }
                    }
                    busy = false
                }
            }
        },
    ) {
        StatusPill(
            text = when {
                session != null -> "Signed in"
                aws.isConfigured -> "Sign in required"
                else -> "Service unavailable"
            },
            backgroundColor = if (session != null) JaauKyaColors.PastelMint else JaauKyaColors.PastelCream,
            contentColor = if (session != null) JaauKyaColors.StatusGreen else JaauKyaColors.StatusAmber,
        )

        if (session != null) {
            Text(session.name.ifBlank { session.email }, fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
            Text(session.email, fontSize = 13.sp, color = JaauKyaColors.Muted)
        } else if (!aws.isConfigured) {
            Text(
                "Jaau Kya? is currently unavailable. Please try again later.",
                fontSize = 13.sp,
                color = JaauKyaColors.Muted,
            )
        } else {
            if (mode == "confirm") {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text("Verify your email", fontWeight = FontWeight.Bold, color = JaauKyaColors.Charcoal)
                    TextButton(
                        onClick = { mode = "signin"; error = ""; notice = "" },
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                    ) {
                        Text("Back to Sign in", color = JaauKyaColors.Coral, fontWeight = FontWeight.Bold)
                    }
                }
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    DarkFilterPill("Sign in", mode == "signin", { mode = "signin"; error = ""; notice = "" })
                    DarkFilterPill("Sign up", mode == "signup", { mode = "signup"; error = ""; notice = "" })
                }
            }

            if (mode == "signup") {
                OutlinedTextField(
                    value = displayName,
                    onValueChange = { displayName = it },
                    label = { Text("Your name") },
                    singleLine = true,
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
            }

            OutlinedTextField(
                value = email,
                onValueChange = { email = it },
                label = { Text("Email") },
                singleLine = true,
                shape = RoundedCornerShape(16.dp),
                modifier = Modifier.fillMaxWidth(),
            )

            if (mode == "signin" || mode == "signup") {
                OutlinedTextField(
                    value = password,
                    onValueChange = { password = it },
                    label = { Text("Password") },
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
            }

            if (mode == "confirm") {
                OutlinedTextField(
                    value = confirmationCode,
                    onValueChange = { confirmationCode = it },
                    label = { Text("Verification code") },
                    singleLine = true,
                    shape = RoundedCornerShape(16.dp),
                    modifier = Modifier.fillMaxWidth(),
                )
                TextButton(
                    onClick = {
                        if (!busy && email.isNotBlank()) {
                            busy = true
                            scope.launch {
                                aws.resendConfirmationCodeCognito(email)
                                    .onSuccess { notice = "Sent a fresh code to ${email.trim()}." }
                                    .onFailure { error = it.message ?: "Unable to resend verification code right now." }
                                busy = false
                            }
                        }
                    },
                ) {
                    Text("Resend verification code", color = JaauKyaColors.Coral, fontWeight = FontWeight.Bold)
                }
            }

            if (busy) LinearProgressIndicator(Modifier.fillMaxWidth(), color = JaauKyaColors.Coral)
            if (notice.isNotBlank()) Text(notice, color = JaauKyaColors.StatusGreen, fontSize = 12.sp)
            if (error.isNotBlank()) Text(error, color = JaauKyaColors.StatusRed, fontSize = 12.sp)
        }
    }
}
