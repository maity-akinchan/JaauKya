package com.jaaukya.app.ui

import com.jaaukya.app.*
import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.region.*
import com.jaaukya.app.ui.screens.social.*
import android.annotation.SuppressLint
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

fun parseHexColor(hex: String, fallback: Color = JaauKyaColors.PastelSky): Color {
    return runCatching {
        val cleaned = hex.trim().removePrefix("#")
        val value = cleaned.toLong(16)
        when (cleaned.length) {
            6 -> Color((0xFF000000L or value).toInt())
            8 -> Color(value.toInt())
            else -> fallback
        }
    }.getOrDefault(fallback)
}

/**
 * Renders a flat-vector landscape vignette for any of India's 36 states & union territories
 * driven by `region.visualTheme`, or loads an optional custom drawable override `region_<slug>`
 * from `res/drawable-nodpi/` if present.
 */
@SuppressLint("DiscouragedApi")
@Composable
fun RegionVectorArt(
    region: IndiaRegion,
    modifier: Modifier = Modifier,
    circular: Boolean = true,
    borderWidth: Dp = 4.dp,
    cornerRadius: Dp = 24.dp,
) {
    val context = LocalContext.current
    val overrideName = remember(region.slug) {
        "region_" + region.slug.replace('-', '_')
    }
    val overrideResId = remember(context, overrideName, circular) {
        val thumbnail = if (circular) {
            context.resources.getIdentifier("${overrideName}_thumb", "drawable", context.packageName)
        } else 0
        thumbnail.takeIf { it != 0 }
            ?: context.resources.getIdentifier(overrideName, "drawable", context.packageName)
    }

    val shape = if (circular) CircleShape else RoundedCornerShape(cornerRadius)
    val shapedModifier = modifier
        .clip(shape)
        .then(
            if (borderWidth > 0.dp) Modifier.border(borderWidth, JaauKyaColors.SurfaceWhite, shape)
            else Modifier,
        )

    val customUrl = region.customPosterUrl?.takeIf { it.isNotBlank() }
    if (customUrl != null) {
        AsyncLocalOrRemoteImage(
            pathOrUrl = customUrl,
            contentDescription = region.name,
            contentScale = ContentScale.Crop,
            modifier = shapedModifier,
        )
        return
    }

    if (overrideResId != 0) {
        Image(
            painter = painterResource(overrideResId),
            contentDescription = region.name,
            contentScale = ContentScale.Crop,
            modifier = shapedModifier,
        )
        return
    }

    val sky = parseHexColor(region.visualTheme.skyHex, JaauKyaColors.PastelSky)
    val hillBack = parseHexColor(region.visualTheme.hillBackHex, Color(0xFF9AC7C2))
    val hillFront = parseHexColor(region.visualTheme.hillFrontHex, Color(0xFF4D8E88))
    val accent = parseHexColor(region.visualTheme.accentHex, JaauKyaColors.Coral)
    val sun = parseHexColor(region.visualTheme.sunHex, JaauKyaColors.SunYellow)

    Box(modifier = shapedModifier) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            drawRect(color = sky)

            // Soft clouds
            val w = size.width
            val h = size.height
            drawCircle(
                color = Color.White.copy(alpha = 0.65f),
                radius = w * 0.08f,
                center = Offset(w * 0.24f, h * 0.25f),
            )
            drawCircle(
                color = Color.White.copy(alpha = 0.65f),
                radius = w * 0.06f,
                center = Offset(w * 0.32f, h * 0.27f),
            )

            // Warm sun
            val sunCenter = Offset(w * 0.72f, h * 0.27f)
            drawCircle(color = sun.copy(alpha = 0.24f), radius = w * 0.14f, center = sunCenter)
            drawCircle(color = sun, radius = w * 0.095f, center = sunCenter)

            when (region.visualTheme.motif) {
                "himalayan_peaks" -> drawHimalayanPeaks(hillBack, hillFront, accent)
                "coastal_palms" -> drawCoastalPalms(hillBack, hillFront, accent)
                "royal_fort" -> drawRoyalFort(hillBack, hillFront, accent)
                "tea_hills" -> drawTeaHills(hillBack, hillFront, accent)
                "backwaters" -> drawBackwaters(hillBack, hillFront, accent)
                "river_ghat" -> drawRiverGhat(hillBack, hillFront, accent)
                "island_lagoon" -> drawIslandLagoon(hillBack, hillFront, accent)
                "plateau_falls" -> drawPlateauFalls(hillBack, hillFront, accent)
                "heritage_arch" -> drawHeritageArch(hillBack, hillFront, accent)
                else -> drawMeadowValley(hillBack, hillFront, accent)
            }
        }
    }
}

private fun DrawScope.drawHimalayanPeaks(back: Color, front: Color, accent: Color) {
    val w = size.width
    val h = size.height
    val backPath = Path().apply {
        moveTo(0f, h)
        lineTo(0f, h * 0.64f)
        lineTo(w * 0.24f, h * 0.34f)
        lineTo(w * 0.50f, h * 0.56f)
        lineTo(w * 0.78f, h * 0.30f)
        lineTo(w, h * 0.54f)
        lineTo(w, h)
        close()
    }
    drawPath(backPath, back)

    // Snow caps
    val snow1 = Path().apply {
        moveTo(w * 0.24f, h * 0.34f)
        lineTo(w * 0.15f, h * 0.46f)
        lineTo(w * 0.23f, h * 0.43f)
        lineTo(w * 0.32f, h * 0.46f)
        close()
    }
    val snow2 = Path().apply {
        moveTo(w * 0.78f, h * 0.30f)
        lineTo(w * 0.68f, h * 0.43f)
        lineTo(w * 0.77f, h * 0.40f)
        lineTo(w * 0.87f, h * 0.44f)
        close()
    }
    drawPath(snow1, Color.White.copy(alpha = 0.9f))
    drawPath(snow2, Color.White.copy(alpha = 0.9f))

    val frontRidge = Path().apply {
        moveTo(0f, h)
        lineTo(0f, h * 0.72f)
        quadraticTo(w * 0.32f, h * 0.56f, w * 0.58f, h * 0.70f)
        quadraticTo(w * 0.82f, h * 0.82f, w, h * 0.66f)
        lineTo(w, h)
        close()
    }
    drawPath(frontRidge, front)

    // Pine trees + warm cabin/roof accent
    listOf(0.16f to 0.70f, 0.25f to 0.73f, 0.84f to 0.72f).forEach { (px, py) ->
        val tree = Path().apply {
            moveTo(w * px, h * (py - 0.11f))
            lineTo(w * (px - 0.045f), h * py)
            lineTo(w * (px + 0.045f), h * py)
            close()
        }
        drawPath(tree, Color(0xFF2E544C))
    }
    drawRoundRect(
        color = accent,
        topLeft = Offset(w * 0.44f, h * 0.68f),
        size = Size(w * 0.12f, h * 0.09f),
        cornerRadius = CornerRadius(6f, 6f),
    )
}

private fun DrawScope.drawCoastalPalms(back: Color, front: Color, accent: Color) {
    val w = size.width
    val h = size.height
    drawRect(color = back, topLeft = Offset(0f, h * 0.58f), size = Size(w, h * 0.42f))
    // Waves
    drawLine(
        color = Color.White.copy(alpha = 0.6f),
        start = Offset(w * 0.12f, h * 0.66f),
        end = Offset(w * 0.38f, h * 0.66f),
        strokeWidth = 4f,
        cap = StrokeCap.Round,
    )
    drawLine(
        color = Color.White.copy(alpha = 0.6f),
        start = Offset(w * 0.54f, h * 0.63f),
        end = Offset(w * 0.84f, h * 0.63f),
        strokeWidth = 4f,
        cap = StrokeCap.Round,
    )
    // Sandy shore + green headland
    val shore = Path().apply {
        moveTo(0f, h)
        lineTo(0f, h * 0.76f)
        quadraticTo(w * 0.42f, h * 0.68f, w, h * 0.82f)
        lineTo(w, h)
        close()
    }
    drawPath(shore, Color(0xFFF6D7A7))
    val hill = Path().apply {
        moveTo(0f, h)
        lineTo(0f, h * 0.78f)
        quadraticTo(w * 0.32f, h * 0.75f, w * 0.62f, h)
        close()
    }
    drawPath(hill, front)

    // Palm tree silhouette
    val trunk = Path().apply {
        moveTo(w * 0.22f, h * 0.82f)
        quadraticTo(w * 0.24f, h * 0.56f, w * 0.31f, h * 0.44f)
    }
    drawPath(trunk, Color(0xFF6B4F3A), style = Stroke(width = w * 0.03f, cap = StrokeCap.Round))
    listOf(-0.12f to -0.04f, 0.12f to -0.03f, -0.09f to 0.07f, 0.10f to 0.06f).forEach { (dx, dy) ->
        drawLine(
            color = front,
            start = Offset(w * 0.31f, h * 0.44f),
            end = Offset(w * (0.31f + dx), h * (0.44f + dy)),
            strokeWidth = w * 0.025f,
            cap = StrokeCap.Round,
        )
    }
    // Sailboat accent
    val sail = Path().apply {
        moveTo(w * 0.66f, h * 0.60f)
        lineTo(w * 0.66f, h * 0.47f)
        lineTo(w * 0.76f, h * 0.58f)
        close()
    }
    drawPath(sail, accent)
}

private fun DrawScope.drawRoyalFort(back: Color, front: Color, accent: Color) {
    val w = size.width
    val h = size.height
    val dunes = Path().apply {
        moveTo(0f, h)
        lineTo(0f, h * 0.66f)
        quadraticTo(w * 0.48f, h * 0.56f, w, h * 0.68f)
        lineTo(w, h)
        close()
    }
    drawPath(dunes, back)

    // Fort wall & towers
    drawRoundRect(
        color = front,
        topLeft = Offset(w * 0.18f, h * 0.48f),
        size = Size(w * 0.64f, h * 0.34f),
        cornerRadius = CornerRadius(10f, 10f),
    )
    // Dome chhatris
    drawCircle(color = accent, radius = w * 0.08f, center = Offset(w * 0.50f, h * 0.46f))
    drawCircle(color = accent, radius = w * 0.05f, center = Offset(w * 0.28f, h * 0.48f))
    drawCircle(color = accent, radius = w * 0.05f, center = Offset(w * 0.72f, h * 0.48f))
    // Arch gate
    drawRoundRect(
        color = Color(0xFFFFF4EA),
        topLeft = Offset(w * 0.44f, h * 0.60f),
        size = Size(w * 0.12f, h * 0.22f),
        cornerRadius = CornerRadius(w * 0.06f, w * 0.06f),
    )
    val foreground = Path().apply {
        moveTo(0f, h)
        lineTo(0f, h * 0.78f)
        quadraticTo(w * 0.5f, h * 0.72f, w, h * 0.80f)
        lineTo(w, h)
        close()
    }
    drawPath(foreground, accent.copy(alpha = 0.88f))
}

private fun DrawScope.drawTeaHills(back: Color, front: Color, accent: Color) {
    val w = size.width
    val h = size.height
    val h1 = Path().apply {
        moveTo(0f, h)
        lineTo(0f, h * 0.56f)
        quadraticTo(w * 0.35f, h * 0.40f, w * 0.70f, h * 0.58f)
        quadraticTo(w * 0.86f, h * 0.65f, w, h * 0.54f)
        lineTo(w, h)
        close()
    }
    drawPath(h1, back)
    val h2 = Path().apply {
        moveTo(0f, h)
        lineTo(0f, h * 0.70f)
        quadraticTo(w * 0.45f, h * 0.54f, w, h * 0.72f)
        lineTo(w, h)
        close()
    }
    drawPath(h2, front)
    // Winding tea terrace path
    val terrace = Path().apply {
        moveTo(w * 0.12f, h * 0.78f)
        quadraticTo(w * 0.50f, h * 0.66f, w * 0.88f, h * 0.76f)
    }
    drawPath(terrace, Color.White.copy(alpha = 0.38f), style = Stroke(width = 5f, cap = StrokeCap.Round))
    drawCircle(color = accent, radius = w * 0.04f, center = Offset(w * 0.42f, h * 0.68f))
}

private fun DrawScope.drawBackwaters(back: Color, front: Color, accent: Color) {
    val w = size.width
    val h = size.height
    val bank = Path().apply {
        moveTo(0f, h * 0.62f)
        quadraticTo(w * 0.38f, h * 0.50f, w * 0.75f, h * 0.60f)
        lineTo(w, h * 0.56f)
        lineTo(w, h * 0.66f)
        lineTo(0f, h * 0.66f)
        close()
    }
    drawPath(bank, back)
    drawRect(color = front, topLeft = Offset(0f, h * 0.64f), size = Size(w, h * 0.36f))
    // Houseboat silhouette
    val boat = Path().apply {
        moveTo(w * 0.30f, h * 0.76f)
        lineTo(w * 0.70f, h * 0.76f)
        lineTo(w * 0.64f, h * 0.82f)
        lineTo(w * 0.36f, h * 0.82f)
        close()
    }
    drawPath(boat, accent)
    drawRoundRect(
        color = Color(0xFFFFF4EA),
        topLeft = Offset(w * 0.38f, h * 0.67f),
        size = Size(w * 0.24f, h * 0.09f),
        cornerRadius = CornerRadius(14f, 14f),
    )
}

private fun DrawScope.drawRiverGhat(back: Color, front: Color, accent: Color) {
    val w = size.width
    val h = size.height
    drawRect(color = back, topLeft = Offset(0f, h * 0.68f), size = Size(w, h * 0.32f))
    // Ghat steps
    for (step in 0..3) {
        val top = h * (0.56f + step * 0.045f)
        drawRect(
            color = if (step % 2 == 0) front else front.copy(alpha = 0.82f),
            topLeft = Offset(0f, top),
            size = Size(w * (0.62f - step * 0.05f), h * 0.045f),
        )
    }
    // Temple spire
    val spire = Path().apply {
        moveTo(w * 0.26f, h * 0.56f)
        lineTo(w * 0.34f, h * 0.34f)
        lineTo(w * 0.42f, h * 0.56f)
        close()
    }
    drawPath(spire, accent)
}

private fun DrawScope.drawIslandLagoon(back: Color, front: Color, accent: Color) {
    val w = size.width
    val h = size.height
    drawRect(color = back, topLeft = Offset(0f, h * 0.60f), size = Size(w, h * 0.40f))
    drawRect(color = front, topLeft = Offset(0f, h * 0.72f), size = Size(w, h * 0.28f))
    // Islet dome
    val islet = Path().apply {
        moveTo(w * 0.16f, h * 0.76f)
        quadraticTo(w * 0.46f, h * 0.58f, w * 0.76f, h * 0.76f)
        close()
    }
    drawPath(islet, Color(0xFFF6D7A7))
    drawCircle(color = accent, radius = w * 0.045f, center = Offset(w * 0.74f, h * 0.62f))
}

private fun DrawScope.drawPlateauFalls(back: Color, front: Color, accent: Color) {
    val w = size.width
    val h = size.height
    val cliff = Path().apply {
        moveTo(0f, h)
        lineTo(0f, h * 0.48f)
        lineTo(w * 0.64f, h * 0.48f)
        lineTo(w * 0.76f, h * 0.72f)
        lineTo(w, h * 0.72f)
        lineTo(w, h)
        close()
    }
    drawPath(cliff, back)
    // Waterfall ribbon
    drawRoundRect(
        color = Color.White.copy(alpha = 0.88f),
        topLeft = Offset(w * 0.44f, h * 0.48f),
        size = Size(w * 0.12f, h * 0.34f),
        cornerRadius = CornerRadius(8f, 8f),
    )
    val pool = Path().apply {
        moveTo(0f, h)
        lineTo(0f, h * 0.80f)
        quadraticTo(w * 0.5f, h * 0.74f, w, h * 0.82f)
        lineTo(w, h)
        close()
    }
    drawPath(pool, front)
    drawCircle(color = accent, radius = w * 0.035f, center = Offset(w * 0.22f, h * 0.46f))
}

private fun DrawScope.drawHeritageArch(back: Color, front: Color, accent: Color) {
    val w = size.width
    val h = size.height
    val lawn = Path().apply {
        moveTo(0f, h)
        lineTo(0f, h * 0.70f)
        quadraticTo(w * 0.5f, h * 0.62f, w, h * 0.72f)
        lineTo(w, h)
        close()
    }
    drawPath(lawn, back)
    // Gateway monument
    drawRoundRect(
        color = front,
        topLeft = Offset(w * 0.26f, h * 0.38f),
        size = Size(w * 0.48f, h * 0.40f),
        cornerRadius = CornerRadius(12f, 12f),
    )
    drawRoundRect(
        color = accent,
        topLeft = Offset(w * 0.24f, h * 0.35f),
        size = Size(w * 0.52f, h * 0.06f),
        cornerRadius = CornerRadius(6f, 6f),
    )
    drawRoundRect(
        color = Color(0xFFFFF4EA),
        topLeft = Offset(w * 0.42f, h * 0.52f),
        size = Size(w * 0.16f, h * 0.26f),
        cornerRadius = CornerRadius(w * 0.08f, w * 0.08f),
    )
}

private fun DrawScope.drawMeadowValley(back: Color, front: Color, accent: Color) {
    val w = size.width
    val h = size.height
    val h1 = Path().apply {
        moveTo(0f, h)
        lineTo(0f, h * 0.58f)
        quadraticTo(w * 0.30f, h * 0.44f, w * 0.65f, h * 0.62f)
        quadraticTo(w * 0.85f, h * 0.70f, w, h * 0.56f)
        lineTo(w, h)
        close()
    }
    drawPath(h1, back)
    val h2 = Path().apply {
        moveTo(0f, h)
        lineTo(0f, h * 0.72f)
        quadraticTo(w * 0.50f, h * 0.56f, w, h * 0.74f)
        lineTo(w, h)
        close()
    }
    drawPath(h2, front)
    drawCircle(color = accent, radius = w * 0.05f, center = Offset(w * 0.30f, h * 0.68f))
    drawCircle(color = Color.White.copy(alpha = 0.75f), radius = w * 0.03f, center = Offset(w * 0.68f, h * 0.72f))
}
