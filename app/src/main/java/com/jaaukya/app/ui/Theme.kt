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
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight

/**
 * Warm travel UI design tokens strictly aligned with the reference mockup palette.
 * Brand logo lives in res/drawable-nodpi/ic_jaaukya_logo.webp for one-file swapping later.
 */
object JaauKyaColors {
    val Canvas = Color(0xFFFAF8F5)
    val SurfaceWhite = Color(0xFFFFFFFF)
    val SearchFill = Color(0xFFF1F3F5)
    val Coral = Color(0xFFEE7A44)
    val CoralDeep = Color(0xFFD5622B)
    val CoralSoft = Color(0xFFFCE0CE)
    val Charcoal = Color(0xFF1C2120)
    val Muted = Color(0xFF6B7280)
    val Divider = Color(0xFFECEFF3)

    val PastelSky = Color(0xFFEAF4F4)
    val PastelMint = Color(0xFFEAF6F0)
    val PastelCream = Color(0xFFFFF4EA)
    val PastelBlush = Color(0xFFFDECE8)
    val SunYellow = Color(0xFFF6C84C)

    val StatusGreen = Color(0xFF1D7A56)
    val StatusAmber = Color(0xFFB85C14)
    val StatusRed = Color(0xFFC0392B)
}

val JakartaFont = FontFamily(
    Font(R.font.jakarta400, FontWeight.Normal),
    Font(R.font.jakarta600, FontWeight.Medium),
    Font(R.font.jakarta600, FontWeight.SemiBold),
    Font(R.font.jakarta800, FontWeight.Bold),
    Font(R.font.jakarta800, FontWeight.ExtraBold),
)

private val JaauKyaScheme = lightColorScheme(
    primary = JaauKyaColors.Coral,
    onPrimary = Color.White,
    primaryContainer = JaauKyaColors.CoralSoft,
    onPrimaryContainer = JaauKyaColors.Charcoal,
    secondary = JaauKyaColors.Charcoal,
    onSecondary = Color.White,
    secondaryContainer = JaauKyaColors.PastelSky,
    onSecondaryContainer = JaauKyaColors.Charcoal,
    tertiary = JaauKyaColors.StatusGreen,
    background = JaauKyaColors.Canvas,
    onBackground = JaauKyaColors.Charcoal,
    surface = JaauKyaColors.SurfaceWhite,
    onSurface = JaauKyaColors.Charcoal,
    surfaceVariant = JaauKyaColors.SearchFill,
    onSurfaceVariant = JaauKyaColors.Muted,
    outline = JaauKyaColors.Divider,
    error = JaauKyaColors.StatusRed,
)

private val BaseType = Typography()
private val JaauKyaTypography = BaseType.copy(
    headlineLarge = BaseType.headlineLarge.copy(fontFamily = JakartaFont, fontWeight = FontWeight.Bold),
    headlineMedium = BaseType.headlineMedium.copy(fontFamily = JakartaFont, fontWeight = FontWeight.Bold),
    headlineSmall = BaseType.headlineSmall.copy(fontFamily = JakartaFont, fontWeight = FontWeight.Bold),
    titleLarge = BaseType.titleLarge.copy(fontFamily = JakartaFont, fontWeight = FontWeight.Bold),
    titleMedium = BaseType.titleMedium.copy(fontFamily = JakartaFont, fontWeight = FontWeight.SemiBold),
    titleSmall = BaseType.titleSmall.copy(fontFamily = JakartaFont, fontWeight = FontWeight.SemiBold),
    bodyLarge = BaseType.bodyLarge.copy(fontFamily = JakartaFont),
    bodyMedium = BaseType.bodyMedium.copy(fontFamily = JakartaFont),
    bodySmall = BaseType.bodySmall.copy(fontFamily = JakartaFont),
    labelLarge = BaseType.labelLarge.copy(fontFamily = JakartaFont, fontWeight = FontWeight.SemiBold),
    labelMedium = BaseType.labelMedium.copy(fontFamily = JakartaFont, fontWeight = FontWeight.SemiBold),
    labelSmall = BaseType.labelSmall.copy(fontFamily = JakartaFont, fontWeight = FontWeight.Medium),
)

@Composable
fun JaauKyaTheme(theme: String = "sunset", content: @Composable () -> Unit) {
    val palette = when (theme) {
        "forest" -> JaauKyaScheme.copy(primary = Color(0xFF14634D),
            primaryContainer = Color(0xFFD6EFE2), background = Color(0xFFF1F8F4))
        "ocean" -> JaauKyaScheme.copy(primary = Color(0xFF225C95),
            primaryContainer = Color(0xFFDDEDFC), background = Color(0xFFF2F7FD))
        else -> JaauKyaScheme
    }
    MaterialTheme(
        colorScheme = palette,
        typography = JaauKyaTypography,
        content = content,
    )
}
