package com.jaaukya.app

import android.content.Context
import kotlinx.serialization.json.Json
import java.util.Locale

object SeedRepository {
    private val json = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    @Volatile
    private var cachedBundle: SeedsBundle? = null

    fun load(context: Context): SeedsBundle {
        cachedBundle?.let { return it }
        synchronized(this) {
            cachedBundle?.let { return it }
            val text = context.resources.openRawResource(R.raw.jaaukya_seeds).bufferedReader().use { it.readText() }
            val bundle = json.decodeFromString<SeedsBundle>(text)
            cachedBundle = bundle
            return bundle
        }
    }

    fun regions(context: Context): List<IndiaRegion> = load(context).regions
    fun states(context: Context): List<IndiaRegion> = load(context).regions.filter { it.type == "state" }
    fun unionTerritories(context: Context): List<IndiaRegion> = load(context).regions.filter { it.type == "ut" }

    fun getRegionByCode(context: Context, code: String): IndiaRegion? =
        load(context).regions.firstOrNull { it.code.equals(code.trim(), ignoreCase = true) }

    fun getRegionBySlug(context: Context, slug: String): IndiaRegion? =
        load(context).regions.firstOrNull { it.slug.equals(slug.trim(), ignoreCase = true) }

    fun templatesForRegion(context: Context, regionCode: String): List<PredefinedTripTemplate> {
        val normalized = regionCode.trim().uppercase(Locale.ROOT)
        val exact = load(context).tripTemplates.filter { it.regionCode.equals(normalized, ignoreCase = true) }
        if (exact.isNotEmpty()) return exact
        val region = getRegionByCode(context, normalized) ?: return emptyList()
        return listOf(
            PredefinedTripTemplate(
                templateId = "tpl-${region.code.lowercase(Locale.ROOT)}",
                regionCode = region.code,
                tagline = region.tagline,
                trip = createTripFromRegionTemplate(context, region.code),
            )
        )
    }

    fun createTripFromRegionTemplate(context: Context, regionCode: String): Trip {
        val normalized = regionCode.trim().uppercase(Locale.ROOT)
        val exact = load(context).tripTemplates.firstOrNull { it.regionCode.equals(normalized, ignoreCase = true) }
        if (exact != null) {
            return exact.trip.copy(
                id = java.util.UUID.randomUUID().toString(),
                revision = 0,
                isPredefined = true,
                templateId = exact.templateId,
                regionCode = exact.regionCode,
            )
        }
        val region = getRegionByCode(context, normalized)
            ?: return Trip(title = "India Trip", destination = "India")
        val first = region.highlights.getOrElse(0) { region.capital }
        val second = region.highlights.getOrElse(1) { region.capital }
        val third = region.highlights.getOrElse(2) { "Local Craft Bazaar" }

        val category = when (region.macroZone) {
            "North" -> "Hills"
            "Northeast" -> "Nature"
            "Islands" -> "Island"
            else -> "Heritage"
        }

        val starterPlan = Plan(
            name = "${region.capital} Option",
            stay = "$first Courtyard Stay",
            rooms = 2,
            nights = 2,
            bus = "${region.capital} Return Express",
            departure = "17:30",
            outing = "$first & $second",
            backup = "$third and regional lunch spot",
            itinerary = listOf(
                Stop(1, "10:30", "Arrive in ${region.capital} & check in"),
                Stop(1, "16:00", "Explore $first"),
                Stop(2, "09:30", "Morning visit to $second"),
                Stop(3, "11:00", "$third & local lunch"),
                Stop(3, "17:30", "Depart ${region.capital}"),
            ),
            prices = listOf(
                Price("Rooms", 200000L, "Per room/night", item = "Stay", party = 3),
                Price("Return travel", 120000L, "Per person", item = "Return"),
                Price("Outbound travel", 120000L, "Per person"),
                Price("Food and local travel", 180000L, "Per person"),
            ),
            end = "15:45",
        )

        val base = Trip(
            id = java.util.UUID.randomUUID().toString(),
            title = "${region.name} Explorer",
            origin = "Home City",
            destination = "$first, ${region.name}",
            dates = "2 nights · ${region.bestMonths}",
            budget = 760000L,
            reason = region.tagline,
            art = region.artIndex % 4,
            category = category,
            regionCode = region.code,
            isPredefined = true,
            templateId = "tpl-${region.code.lowercase(Locale.ROOT)}",
            members = listOf(
                Member("You", going = true, consent = true),
                Member("Friend 1", going = true, consent = true),
                Member("Friend 2", going = true, consent = true),
            ),
            options = listOf(starterPlan),
            selected = 0,
            tasks = listOf(
                Task("Does the ${region.capital} stay include breakfast and luggage storage?", "Stay", "You"),
                Task("Will these rooms fit everyone at the quoted rate?", "Occupancy", "You"),
                Task("How far is the stay from the main ${region.capital} transit hub?", "Pickup"),
                Task("What is the confirmed return departure timing and fare?", "Return"),
                Task("Are local entry timings confirmed for $first and $second?", "Outing"),
            ),
            revision = 0,
        )
        return base.withPlan(starterPlan)
    }

    fun spotsForRegion(
        context: Context,
        regionCode: String,
        localSpots: List<Spot>,
        userRatings: Map<String, Int>,
        userHighlights: Set<String>,
    ): List<Spot> {
        val merged = (localSpots + load(context).spots)
            .filter { it.regionCode.equals(regionCode, ignoreCase = true) }
            .distinctBy { it.id }

        return merged.map { spot ->
            val userRating = userRatings[spot.id]
            val userHighlight = spot.id in userHighlights
            val adjustedCount = if (userRating != null) spot.ratingCount + 1 else spot.ratingCount
            val adjustedSum = if (userRating != null) spot.ratingSum + userRating else spot.ratingSum
            val avg = if (adjustedCount > 0) (adjustedSum.toDouble() / adjustedCount) else spot.averageRating
            spot.copy(
                averageRating = avg,
                ratingCount = adjustedCount,
                ratingSum = adjustedSum,
                highlightCount = spot.highlightCount + if (userHighlight) 1 else 0,
                highlightedByUser = (spot.highlightedByUser == true) || userHighlight,
            )
        }
    }

    fun threadsForRegion(
        context: Context,
        regionCode: String,
        localThreads: List<CommunityThread>,
        localComments: Map<String, List<CommunityComment>>,
    ): List<CommunityThread> {
        return (localThreads + load(context).communityThreads)
            .filter { it.regionCode.equals(regionCode, ignoreCase = true) }
            .distinctBy { it.id }
            .map { thread ->
                val extraComments = localComments[thread.id]?.size ?: 0
                thread.copy(commentCount = thread.commentCount + extraComments)
            }
    }

    fun allThreads(
        context: Context,
        localThreads: List<CommunityThread>,
        localComments: Map<String, List<CommunityComment>>,
    ): List<CommunityThread> {
        return (localThreads + load(context).communityThreads)
            .distinctBy { it.id }
            .map { thread ->
                val extraComments = localComments[thread.id]?.size ?: 0
                thread.copy(commentCount = thread.commentCount + extraComments)
            }
    }

    fun eventsForRegion(context: Context, regionCode: String): List<UpcomingEvent> =
        load(context).events.filter { it.regionCode.equals(regionCode, ignoreCase = true) }

    fun searchLocally(
        context: Context,
        query: String,
        regionCode: String? = null,
        category: String? = null,
        localSpots: List<Spot> = emptyList(),
        localThreads: List<CommunityThread> = emptyList(),
    ): PlaceSearchResponse {
        val tokens = query.lowercase(Locale.ROOT)
            .replace(Regex("[^a-z0-9\\s-]"), " ")
            .split(Regex("\\s+"))
            .filter { it.length >= 2 }
        val normalizedRegion = regionCode?.trim()?.uppercase(Locale.ROOT)?.takeIf { it.isNotBlank() }
        val bundle = load(context)

        val allSpots = (localSpots + bundle.spots).distinctBy { it.id }.filter { spot ->
            (normalizedRegion == null || spot.regionCode.equals(normalizedRegion, ignoreCase = true)) &&
                (category.isNullOrBlank() || category == "all" || spot.category.equals(category, ignoreCase = true))
        }

        val matchedSpots = allSpots.mapNotNull { spot ->
            val region = getRegionByCode(context, spot.regionCode)
            if (tokens.isEmpty()) return@mapNotNull spot to 1
            val hay = listOf(
                spot.name,
                spot.city,
                spot.category,
                spot.tags.joinToString(" "),
                spot.summary,
                region?.name.orEmpty(),
                region?.capital.orEmpty(),
            ).joinToString(" ").lowercase(Locale.ROOT)
            val score = tokens.count { hay.contains(it) }
            if (score > 0) spot to score else null
        }.sortedByDescending { it.second }.map { it.first }

        val allThreads = (localThreads + bundle.communityThreads).distinctBy { it.id }.filter { thread ->
            normalizedRegion == null || thread.regionCode.equals(normalizedRegion, ignoreCase = true)
        }
        val matchedThreads = allThreads.mapNotNull { thread ->
            val region = getRegionByCode(context, thread.regionCode)
            if (tokens.isEmpty()) return@mapNotNull thread to 1
            val hay = listOf(
                thread.title,
                thread.body,
                thread.spotName.orEmpty(),
                thread.tags.joinToString(" "),
                region?.name.orEmpty(),
            ).joinToString(" ").lowercase(Locale.ROOT)
            val score = tokens.count { hay.contains(it) }
            if (score > 0) thread to score else null
        }.sortedByDescending { it.second }.map { it.first }

        val overview = if (matchedSpots.isEmpty() && matchedThreads.isEmpty()) {
            "No matching places found in local guides yet. Try a state name, city, or spot type like cafe or fort."
        } else {
            "Found ${matchedSpots.size} curated & community spots and ${matchedThreads.size} regional notes for \"$query\"."
        }

        return PlaceSearchResponse(
            query = query,
            regionCode = normalizedRegion,
            aiOverview = overview,
            spots = matchedSpots,
            communityMentions = matchedThreads,
            externalResults = emptyList(),
            sourcesUsed = PlaceSearchSourcesUsed(community = true),
            searchNotice = "Showing regional guides and community notes. Sign in for live place discovery.",
        )
    }

    private val piiRegexes = listOf(
        Regex("[A-Z0-9._%+-]+@[A-Z0-9.-]+\\.[A-Z]{2,}", RegexOption.IGNORE_CASE),
        Regex("(?:\\+91[\\s-]?)?[6-9]\\d{9}\\b"),
        Regex("(?:\\+91[\\s-]?)?[6-9]\\d{4}[\\s-]?\\d{5}\\b"),
        Regex("\\b\\d{4}[\\s-]?\\d{4}[\\s-]?\\d{4}\\b"),
        Regex("\\b[A-Z]{5}\\d{4}[A-Z]\\b"),
        Regex("\\b(home address is|phone number is|whatsapp me at|call me at)\\b", RegexOption.IGNORE_CASE),
    )

    private val toxicRegexes = listOf(
        Regex("\\b(kill yourself|kys|terrorist|rape|molest|porn|xxx|escort|fuck(?:ing|er|ed|s)?|bitch|bastard|asshole|cunt|stalker)\\b", RegexOption.IGNORE_CASE),
        Regex("\\b(madarchod|behenchod|bhosdike|chutiya|harami|randi)\\b", RegexOption.IGNORE_CASE),
        Regex("(मादरचोद|बहनचोद|चूतिया|हरामी|भोसड़ीके|रंडी)"),
        Regex("\\b(hate all|attack them|beat them up)\\b", RegexOption.IGNORE_CASE),
    )

    private val spamRegexes = listOf(
        Regex("\\b(buy followers|crypto giveaway|click here to win|guaranteed profit|telegram channel|whatsapp group link|bit\\.ly|tinyurl\\.com|loan approval)\\b", RegexOption.IGNORE_CASE),
    )

    private val unreliableCommitmentRegexes = listOf(
        Regex("\\b(weather forecast|rain forecast|rainy forecast|sunny forecast|snow forecast|will definitely rain|won't rain|no rain guaranteed|zero chance of rain|guaranteed sunshine|temperature will be)\\b", RegexOption.IGNORE_CASE),
        Regex("\\d+\\s?°\\s?[cf]\\b", RegexOption.IGNORE_CASE),
        Regex("\\b(100%\\s*safe|guaranteed safe|safe road guaranteed|completely safe road|zero accident|safety score\\s*:?\\s*\\d+|officially certified safe)\\b", RegexOption.IGNORE_CASE),
    )

    fun moderateTextLocally(text: String): ModerationResult {
        val trimmed = text.trim()
        if (trimmed.isEmpty()) {
            return ModerationResult(
                approved = false,
                reasonCode = "EMPTY_CONTENT",
                consumerMessage = "Please enter a message before posting.",
            )
        }
        if (piiRegexes.any { it.containsMatchIn(trimmed) }) {
            return ModerationResult(
                approved = false,
                reasonCode = "PII_DETECTED",
                consumerMessage = "For privacy, please remove phone numbers, email addresses, or personal ID numbers before sharing.",
            )
        }
        if (toxicRegexes.any { it.containsMatchIn(trimmed) }) {
            return ModerationResult(
                approved = false,
                reasonCode = "TOXIC_CONTENT",
                consumerMessage = "This post couldn't be shared because it goes against our community guidelines. Please keep discussions respectful.",
            )
        }
        val urlCount = Regex("https?://", RegexOption.IGNORE_CASE).findAll(trimmed).count()
        if (urlCount >= 2 || spamRegexes.any { it.containsMatchIn(trimmed) }) {
            return ModerationResult(
                approved = false,
                reasonCode = "SPAM_DETECTED",
                consumerMessage = "Promotional links or spam aren't allowed in regional community posts.",
            )
        }
        if (unreliableCommitmentRegexes.any { it.containsMatchIn(trimmed) }) {
            return ModerationResult(
                approved = false,
                reasonCode = "UNRELIABLE_COMMITMENT",
                consumerMessage = "Please avoid weather forecasts, temperatures, or safety guarantees. Share seasonal tips and personal observations instead.",
            )
        }
        return ModerationResult(approved = true)
    }
}
