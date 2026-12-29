package com.jaaukya.app.ui.components

import com.jaaukya.app.*
import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.URL

// Decode at display size, accounting for the rotation of camera photos on API 26+.
private fun decode(maxEdge: Int, open: () -> InputStream): Bitmap {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    open().use { BitmapFactory.decodeStream(it, null, options) }
    require(options.outWidth > 0 && options.outHeight > 0)
    while (maxOf(options.outWidth, options.outHeight) / options.inSampleSize.coerceAtLeast(1) > maxEdge) {
        options.inSampleSize = options.inSampleSize.coerceAtLeast(1) * 2
    }
    options.inJustDecodeBounds = false
    val source = requireNotNull(open().use { BitmapFactory.decodeStream(it, null, options) })
    val orientation = runCatching { open().use { ExifInterface(it).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1) } }.getOrDefault(1)
    val matrix = Matrix().apply {
        when (orientation) {
            2 -> setScale(-1f, 1f)
            3 -> setRotate(180f)
            4 -> setScale(1f, -1f)
            5 -> { setRotate(90f); postScale(-1f, 1f) }
            6 -> setRotate(90f)
            7 -> { setRotate(-90f); postScale(-1f, 1f) }
            8 -> setRotate(-90f)
        }
    }
    return Bitmap.createBitmap(source, 0, 0, source.width, source.height, matrix, true)
}

internal suspend fun galleryJpeg(context: Context, uri: Uri) = withContext(Dispatchers.IO) {
    val bitmap = decode(2048) { requireNotNull(context.contentResolver.openInputStream(uri)) }
    val bytes = ByteArrayOutputStream()
    check(bitmap.compress(Bitmap.CompressFormat.JPEG, 88, bytes))
    require(bytes.size() in 1..5 * 1024 * 1024)
    bytes.toByteArray()
}

internal suspend fun galleryVideoBytes(context: Context, uri: Uri): ByteArray = withContext(Dispatchers.IO) {
    val maxBytes = 25 * 1024 * 1024
    requireNotNull(context.contentResolver.openInputStream(uri)).use { input ->
        val out = ByteArrayOutputStream()
        val buf = ByteArray(16384)
        while (true) {
            val read = input.read(buf)
            if (read < 0) break
            require(out.size() + read <= maxBytes) { "Video must be under 25 MB." }
            out.write(buf, 0, read)
        }
        require(out.size() > 0) { "Empty video file." }
        out.toByteArray()
    }
}

private val downloadSlots = Semaphore(2)

@Composable
internal fun GalleryPhoto(path: String, label: String, modifier: Modifier, thumbnail: Boolean = false) {
    val context = LocalContext.current
    var bitmap by remember(path, thumbnail) { mutableStateOf<Bitmap?>(null) }
    var failed by remember(path, thumbnail) { mutableStateOf(false) }
    LaunchedEffect(path, thumbnail) {
        bitmap = withContext(Dispatchers.IO) {
            runCatching {
                val edge = if (thumbnail) 512 else 2048
                if (path.startsWith("content://")) {
                    decode(edge) { requireNotNull(context.contentResolver.openInputStream(Uri.parse(path))) }
                } else downloadSlots.withPermit {
                    require(path.startsWith("https://"))
                    val connection = URL(path).openConnection().apply { connectTimeout = 8000; readTimeout = 15000 }
                    val data = connection.getInputStream().use { input ->
                        val output = ByteArrayOutputStream()
                        val buffer = ByteArray(16384)
                        while (true) {
                            val count = input.read(buffer)
                            if (count < 0) break
                            require(output.size() + count <= 5 * 1024 * 1024)
                            output.write(buffer, 0, count)
                        }
                        output.toByteArray()
                    }
                    decode(edge) { data.inputStream() }
                }
            }.getOrNull()
        }
        failed = bitmap == null
    }
    Box(modifier.background(if (thumbnail) JaauKyaColors.PastelSky else JaauKyaColors.PastelCream),
        contentAlignment = Alignment.Center) {
        val image = bitmap
        if (image != null) Image(image.asImageBitmap(), label, Modifier.matchParentSize(),
            contentScale = if (thumbnail) ContentScale.Crop else ContentScale.Crop)
        else if (failed) Text("Unavailable", color = JaauKyaColors.CoralDeep)
        else CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
    }
}
