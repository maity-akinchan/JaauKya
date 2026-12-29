package com.jaaukya.app.platform

import com.jaaukya.app.*
import com.jaaukya.app.R
import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*
import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.platform.LocalContext
import androidx.core.app.NotificationCompat
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.launch
import java.security.MessageDigest
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.coroutines.suspendCoroutine

private const val CHANNEL = "activity"
private fun Context.settings() = getSharedPreferences("jk-push",Context.MODE_PRIVATE)
private fun digest(sub:String) = MessageDigest.getInstance("SHA-256").digest(sub.toByteArray())
    .joinToString("") { "%02x".format(it) }

class PushService : FirebaseMessagingService() {
    override fun onMessageReceived(message: RemoteMessage) {
        val sub = AwsGatewayClient(this).currentSession()?.sub ?: return
        if (!settings().getBoolean(sub,false) || message.data["account"] != digest(sub)) return
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val manager = getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL,"My Circle",NotificationManager.IMPORTANCE_DEFAULT))
        val open = Intent(this,MainActivity::class.java).putExtra("updates",true)
        val intent = PendingIntent.getActivity(this,1,open,PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        manager.notify(message.data["event"].hashCode(), NotificationCompat.Builder(this,CHANNEL)
            .setSmallIcon(R.mipmap.ic_launcher).setContentTitle("Jaau Kya?")
            .setContentText("New activity · Open My Circle").setContentIntent(intent).setAutoCancel(true).build())
    }
}

private suspend fun register(aws: AwsGatewayClient) {
    val token = suspendCoroutine<String> { continuation ->
        FirebaseMessaging.getInstance().token.addOnCompleteListener {
            if (it.isSuccessful) continuation.resume(it.result)
            else continuation.resumeWithException(it.exception ?: IllegalStateException())
        }
    }
    aws.pushToken(token).getOrThrow()
}

@Composable
internal fun RefreshPush(aws: AwsGatewayClient, sub:String) {
    val context = LocalContext.current
    LaunchedEffect(sub) {
        if (context.settings().getBoolean(sub,false)) runCatching { register(aws) }
    }
}

@Composable
internal fun PushControl(aws: AwsGatewayClient, sub:String) {
    val context = LocalContext.current
    if (FirebaseApp.getApps(context).isEmpty()) return
    val scope = rememberCoroutineScope()
    var enabled by remember(sub) { mutableStateOf(context.settings().getBoolean(sub,false)) }
    var busy by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf("") }
    fun update(allow:Boolean) {
        busy = true
        notice = ""
        scope.launch {
            if (!allow) {
                context.settings().edit().putBoolean(sub,false).apply()
                enabled = false
            }
            runCatching {
                if (allow) register(aws) else aws.pushToken(null).getOrThrow()
            }.onSuccess {
                context.settings().edit().putBoolean(sub,allow).apply()
                enabled = allow
            }.onFailure { notice = "Couldn’t sync notifications." }
            busy = false
        }
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        if (it) update(true) else notice = "Notifications are disabled in Android settings."
    }
    TextButton(enabled = !busy, onClick = {
        if (enabled) update(false)
        else if (Build.VERSION.SDK_INT >= 33) permission.launch(Manifest.permission.POST_NOTIFICATIONS)
        else update(true)
    }) { Text(if (enabled) "Disable push notifications" else "Enable push notifications") }
    if (notice.isNotEmpty()) Text(notice)
}
