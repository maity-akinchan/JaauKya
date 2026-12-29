package com.jaaukya.app.ui.screens.region

import com.jaaukya.app.*
import com.jaaukya.app.data.*
import com.jaaukya.app.data.network.*
import com.jaaukya.app.domain.*
import com.jaaukya.app.platform.*
import com.jaaukya.app.ui.*
import com.jaaukya.app.ui.components.*
import com.jaaukya.app.ui.screens.*
import com.jaaukya.app.ui.screens.social.*
import androidx.compose.foundation.layout.*
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.AddCircleOutline
import androidx.compose.material.icons.rounded.ArrowBackIosNew
import androidx.compose.material.icons.rounded.Event
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

@Composable
internal fun RegionHeroHeader(
    region: IndiaRegion,
    onBack: () -> Unit,
) {
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(228.dp),
    ) {
        RegionVectorArt(
            region = region,
            circular = false,
            borderWidth = 0.dp,
            cornerRadius = 0.dp,
            modifier = Modifier.fillMaxSize(),
        )
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 14.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            CircleIconButton(
                icon = Icons.Rounded.ArrowBackIosNew,
                contentDescription = "Back to Explore",
                onClick = onBack,
            )
            StatusPill(
                text = if (region.type == "ut") "Union Territory" else "${region.macroZone} India",
                backgroundColor = JaauKyaColors.SurfaceWhite,
                contentColor = JaauKyaColors.Charcoal,
            )
        }
    }
}

@Composable
internal fun RegionPlansTab(
    regionCode: String,
    templates: List<PredefinedTripTemplate>,
    onUseTemplateTrip: (Trip) -> Unit,
) {
    val context = LocalContext.current
    templates.forEach { tpl ->
        Panel(containerColor = JaauKyaColors.PastelSky) {
            StatusPill(
                text = tpl.trip.category.ifBlank { "Curated Plan" },
                backgroundColor = JaauKyaColors.SurfaceWhite,
                contentColor = JaauKyaColors.CoralDeep,
            )
            Spacer(Modifier.height(8.dp))
            Text(tpl.trip.title, fontSize = 19.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
            Text(tpl.tagline, fontSize = 13.sp, color = JaauKyaColors.Muted, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Spacer(Modifier.height(6.dp))
            Text(
                "${tpl.trip.dates} · ${tpl.trip.tasks.size} checks",
                fontSize = 12.sp,
                fontWeight = FontWeight.SemiBold,
                color = JaauKyaColors.Charcoal,
            )
            Spacer(Modifier.height(12.dp))
            CoralPillButton(
                text = "Use this plan",
                leadingIcon = Icons.Rounded.AddCircleOutline,
                onClick = {
                    val cloned = SeedRepository.createTripFromRegionTemplate(context, regionCode)
                    onUseTemplateTrip(cloned)
                },
                modifier = Modifier.fillMaxWidth(),
            )
        }
    }
}

@Composable
internal fun RegionEventsTab(
    regionName: String,
    isSignedIn: Boolean,
    awsConfigured: Boolean,
    eventsResponse: UpcomingEventsResponse?,
    seededEvents: List<UpcomingEvent>,
) {
    val context = LocalContext.current
    val activeEvents = eventsResponse?.events?.takeIf { it.isNotEmpty() } ?: seededEvents
    val notice = eventsResponse?.notice
        ?: if (!isSignedIn || !awsConfigured) {
            "Showing curated seasonal & cultural calendar for $regionName."
        } else null

    if (!notice.isNullOrBlank()) {
        StatusPill(
            text = notice,
            backgroundColor = JaauKyaColors.PastelCream,
            contentColor = JaauKyaColors.StatusAmber,
        )
    }
    eventsResponse?.aiOverview?.takeIf { it.isNotBlank() }?.let { overview ->
        Panel(containerColor = JaauKyaColors.PastelSky) {
            Text(overview, fontSize = 13.sp, color = JaauKyaColors.Charcoal)
        }
    }
    activeEvents.forEach { event ->
        Panel(containerColor = JaauKyaColors.Canvas) {
            StatusPill(
                text = "${event.category.replaceFirstChar { it.uppercase() }} · ${event.dateLabel}",
                backgroundColor = JaauKyaColors.PastelMint,
                contentColor = JaauKyaColors.StatusGreen,
            )
            Spacer(Modifier.height(6.dp))
            Text(event.title, fontSize = 16.sp, fontWeight = FontWeight.ExtraBold, color = JaauKyaColors.Charcoal)
            Text(event.venue, fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = JaauKyaColors.Muted)
            Spacer(Modifier.height(4.dp))
            Text(event.summary, fontSize = 13.sp, color = JaauKyaColors.Charcoal)
            Spacer(Modifier.height(10.dp))
            CoralPillButton(
                text = "Add to calendar",
                soft = true,
                leadingIcon = Icons.Rounded.Event,
                onClick = {
                    AndroidIntegrations.addToCalendar(
                        context = context,
                        title = event.title,
                        location = listOf(event.venue, regionName)
                            .filter { it.isNotBlank() }
                            .joinToString(", "),
                        description = "${event.dateLabel}\n${event.summary}",
                    )
                },
            )
        }
    }
}
