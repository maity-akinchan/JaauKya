package com.jaaukya.app.ui.screens

import com.jaaukya.app.*
import com.jaaukya.app.R
import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.input.KeyboardType

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch

@Composable
fun FailClosedGateScreen(
    icon: ImageVector,
    title: String,
    message: String,
    primaryLabel: String,
    onPrimary: () -> Unit,
    secondaryLabel: String? = null,
    onSecondary: (() -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    Surface(
        modifier = modifier.fillMaxSize(),
        color = JaauKyaColors.Canvas,
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .safeDrawingPadding().imePadding()
                .padding(24.dp),
            contentAlignment = Alignment.Center,
        ) {
            Panel(
                containerColor = JaauKyaColors.SurfaceWhite,
                modifier = Modifier.widthIn(max = 420.dp),
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Box(
                        modifier = Modifier
                            .size(64.dp)
                            .clip(CircleShape)
                            .background(JaauKyaColors.CoralSoft),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = icon,
                            contentDescription = title,
                            tint = JaauKyaColors.CoralDeep,
                            modifier = Modifier.size(30.dp),
                        )
                    }
                    Text(
                        text = title,
                        fontSize = 22.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = JaauKyaColors.Charcoal,
                        textAlign = TextAlign.Center,
                    )
                    Text(
                        text = message,
                        fontSize = 14.sp,
                        color = JaauKyaColors.Muted,
                        textAlign = TextAlign.Center,
                    )
                    Spacer(Modifier.height(4.dp))
                    CoralPillButton(
                        text = primaryLabel,
                        onClick = onPrimary,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    if (!secondaryLabel.isNullOrBlank() && onSecondary != null) {
                        CoralPillButton(
                            text = secondaryLabel,
                            soft = true,
                            onClick = onSecondary,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                }
            }
        }
    }
}

/**
 * Full-screen mandatory authentication gate.
 * Zero guest bypass, zero skip button: users must sign in against the configured backend.
 */
@Composable
fun AuthGateScreen(
    aws: AwsGatewayClient,
    initialError: String = "",
    onSignedIn: (AwsSession) -> Unit,
    modifier: Modifier = Modifier,
) {
    val scope = rememberCoroutineScope()
    var mode by rememberSaveable { mutableStateOf("signin") } // signin | signup | confirm
    var displayName by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf(aws.lastEmail()) }
    var password by remember { mutableStateOf("") }
    var verificationCode by rememberSaveable { mutableStateOf("") }
    var busy by rememberSaveable { mutableStateOf(false) }
    var error by rememberSaveable(initialError) { mutableStateOf(initialError) }
    var notice by rememberSaveable { mutableStateOf("") }

    Surface(
        modifier = modifier.fillMaxSize(),
        color = JaauKyaColors.Canvas,
    ) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .safeDrawingPadding().imePadding()
                .verticalScroll(rememberScrollState())
                .padding(20.dp),
            contentAlignment = Alignment.Center,
        ) {
            Panel(
                containerColor = JaauKyaColors.SurfaceWhite,
                modifier = Modifier.widthIn(max = 440.dp),
            ) {
                Column(
                    modifier = Modifier.fillMaxWidth(),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Image(
                            painter = painterResource(R.drawable.ic_jaaukya_logo),
                            contentDescription = "Jaau Kya?",
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .size(52.dp)
                                .clip(RoundedCornerShape(16.dp)),
                        )
                        Column {
                            Text(
                                text = "Jaau Kya?",
                                fontSize = 22.sp,
                                fontWeight = FontWeight.ExtraBold,
                                color = JaauKyaColors.Charcoal,
                            )
                            Text(
                                text = "Friends ke saath planning.\nGhar walon ke saath understanding.\nAur apne liye thodi travelling.",
                                fontSize = 12.sp,
                                color = JaauKyaColors.Muted,
                            )
                        }
                    }

                    if (mode == "signin") {
                        Image(
                            painter = painterResource(R.drawable.welcome_winter),
                            contentDescription = null,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxWidth().height(132.dp).clip(RoundedCornerShape(20.dp)),
                        )
                    }

                    if (mode == "confirm") {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween,
                        ) {
                            Text(
                                text = "Verify your email",
                                fontSize = 16.sp,
                                fontWeight = FontWeight.ExtraBold,
                                color = JaauKyaColors.Charcoal,
                            )
                            TextButton(
                                onClick = { mode = "signin"; error = ""; notice = "" },
                                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                            ) {
                                Text("Back to Sign in", color = JaauKyaColors.Coral, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                            }
                        }
                    } else {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            DarkFilterPill(
                                label = "Sign in",
                                selected = mode == "signin",
                                onClick = { mode = "signin"; error = ""; notice = "" },
                            )
                            DarkFilterPill(
                                label = "Create account",
                                selected = mode == "signup",
                                onClick = { mode = "signup"; error = ""; notice = "" },
                            )
                        }
                    }

                    if (notice.isNotBlank()) {
                        StatusPill(
                            text = notice,
                            backgroundColor = JaauKyaColors.PastelMint,
                            contentColor = JaauKyaColors.StatusGreen,
                        )
                    }
                    if (error.isNotBlank()) {
                        StatusPill(
                            text = error,
                            backgroundColor = JaauKyaColors.CoralSoft,
                            contentColor = JaauKyaColors.CoralDeep,
                        )
                    }

                    if (mode == "signup") {
                        OutlinedTextField(
                            value = displayName,
                            onValueChange = { displayName = it },
                            label = { Text("Full name") },
                            singleLine = true,
                            shape = RoundedCornerShape(16.dp),
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }

                    OutlinedTextField(
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                        value = email,
                        onValueChange = { email = it },
                        label = { Text("Email") },
                        singleLine = true,
                        shape = RoundedCornerShape(16.dp),
                        modifier = Modifier.fillMaxWidth().semantics { contentType = ContentType.Username },
                    )
                    if (mode == "signin" && email.isNotBlank() && email == aws.lastEmail()) {
                        TextButton(onClick = { aws.forgetEmail(); email = ""; password = "" }) { Text("Use another account") }
                    }

                    if (mode == "signin" || mode == "signup") {
                        OutlinedTextField(
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                            value = password,
                            onValueChange = { password = it },
                            label = { Text("Password") },
                            singleLine = true,
                            visualTransformation = PasswordVisualTransformation(),
                            shape = RoundedCornerShape(16.dp),
                            modifier = Modifier.fillMaxWidth().semantics {
                                contentType = if (mode == "signin") ContentType.Password else ContentType.NewPassword
                            },
                        )
                    }

                    if (mode == "confirm") {
                        OutlinedTextField(
                            value = verificationCode,
                            onValueChange = { verificationCode = it },
                            label = { Text("6-digit verification code") },
                            singleLine = true,
                            shape = RoundedCornerShape(16.dp),
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }

                    if (busy) {
                        LinearProgressIndicator(
                            modifier = Modifier.fillMaxWidth(),
                            color = JaauKyaColors.Coral,
                        )
                    }

                    CoralPillButton(
                        text = when (mode) {
                            "signup" -> if (busy) "Creating account…" else "Create account"
                            "confirm" -> if (busy) "Verifying…" else "Verify & continue"
                            else -> if (busy) "Signing in…" else "Sign in"
                        },
                        leadingIcon = Icons.Rounded.Lock,
                        onClick = {
                            if (busy) return@CoralPillButton
                            error = ""
                            notice = ""
                            when (mode) {
                                "signin" -> {
                                    if (email.isBlank() || password.isBlank()) {
                                        error = "Enter your email and password."
                                        return@CoralPillButton
                                    }
                                    busy = true
                                    scope.launch {
                                        aws.signInCognito(email, password)
                                            .onSuccess { onSignedIn(it) }
                                            .onFailure { err ->
                                                val msg = err.message ?: "Unable to sign in. Please check your email and password."
                                                if (msg.contains("verify your email", ignoreCase = true)) {
                                                    mode = "confirm"
                                                    notice = msg
                                                } else {
                                                    error = msg
                                                }
                                            }
                                        busy = false
                                    }
                                }

                                "signup" -> {
                                    if (displayName.isBlank() || email.isBlank() || password.length < 8) {
                                        error = "Enter your name, email, and an 8+ character password."
                                        return@CoralPillButton
                                    }
                                    busy = true
                                    scope.launch {
                                        aws.signUpCognito(email, password, displayName)
                                            .onSuccess { confirmed ->
                                                if (confirmed) {
                                                    aws.signInCognito(email, password)
                                                        .onSuccess { onSignedIn(it) }
                                                        .onFailure {
                                                            mode = "signin"
                                                            notice = "Account created. Please sign in."
                                                        }
                                                } else {
                                                    mode = "confirm"
                                                    notice = "Verification code sent to ${email.trim()}."
                                                }
                                            }
                                            .onFailure { err ->
                                                error = err.message ?: "Unable to create your account right now."
                                            }
                                        busy = false
                                    }
                                }

                                "confirm" -> {
                                    if (email.isBlank() || verificationCode.isBlank()) {
                                        error = "Enter your email and verification code."
                                        return@CoralPillButton
                                    }
                                    busy = true
                                    scope.launch {
                                        aws.confirmSignUpCognito(email, verificationCode)
                                            .onSuccess {
                                                if (password.isNotBlank()) {
                                                    aws.signInCognito(email, password)
                                                        .onSuccess { onSignedIn(it) }
                                                        .onFailure {
                                                            mode = "signin"
                                                            notice = "Email verified. Sign in with your password."
                                                        }
                                                } else {
                                                    mode = "signin"
                                                    notice = "Email verified. Sign in with your password."
                                                }
                                            }
                                            .onFailure { err ->
                                                error = err.message ?: "Verification code didn't match or expired."
                                            }
                                        busy = false
                                    }
                                }
                            }
                        },
                        modifier = Modifier.fillMaxWidth(),
                    )

                    if (mode == "confirm") {
                        TextButton(
                            onClick = {
                                if (busy || email.isBlank()) return@TextButton
                                busy = true
                                scope.launch {
                                    aws.resendConfirmationCodeCognito(email)
                                        .onSuccess { notice = "Sent a fresh code to ${email.trim()}." }
                                        .onFailure { error = it.message ?: "Unable to resend verification code right now." }
                                    busy = false
                                }
                            },
                            modifier = Modifier.align(Alignment.CenterHorizontally),
                        ) {
                            Text("Resend verification code", color = JaauKyaColors.Coral, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }
    }
}
