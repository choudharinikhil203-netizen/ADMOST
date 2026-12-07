import Foundation

public struct QorvyntaraPrivacyConsent: Sendable {
    public let gdprApplies: Bool
    public let gdprConsentString: String?
    public let dpdpConsent: Bool
    public let coppaChildDirected: Bool

    public init(
        gdprApplies: Bool = false,
        gdprConsentString: String? = nil,
        dpdpConsent: Bool = false,
        coppaChildDirected: Bool = false
    ) {
        self.gdprApplies = gdprApplies
        self.gdprConsentString = gdprConsentString
        self.dpdpConsent = dpdpConsent
        self.coppaChildDirected = coppaChildDirected
    }
}

public struct QorvyntaraAdsConfiguration: Sendable {
    public let apiBaseURL: URL
    public let appID: String
    public let apiKey: String
    public let testMode: Bool
    public let maxRetries: Int
    public let consent: QorvyntaraPrivacyConsent

    public init(
        apiBaseURL: URL,
        appID: String,
        apiKey: String,
        testMode: Bool = false,
        maxRetries: Int = 2,
        consent: QorvyntaraPrivacyConsent = QorvyntaraPrivacyConsent()
    ) {
        self.apiBaseURL = apiBaseURL
        self.appID = appID
        self.apiKey = apiKey
        self.testMode = testMode
        self.maxRetries = maxRetries
        self.consent = consent
    }
}

public struct QorvyntaraAdRequest: Sendable {
    public let adUnitID: String
    public let format: String
    public let country: String?

    public init(adUnitID: String, format: String, country: String? = nil) {
        self.adUnitID = adUnitID
        self.format = format
        self.country = country
    }
}

public struct QorvyntaraCreative: Codable, Sendable {
    public let id: String
    public let title: String
    public let description: String?
    public let assetURL: String
    public let landingURL: String?
    public let callToAction: String?

    enum CodingKeys: String, CodingKey {
        case id, title, description
        case assetURL = "assetUrl"
        case landingURL = "landingUrl"
        case callToAction
    }
}

public struct QorvyntaraTracking: Codable, Sendable {
    public let impressionURL: String
    public let clickURL: String
    public let rewardURL: String?

    enum CodingKeys: String, CodingKey {
        case impressionURL = "impressionUrl"
        case clickURL = "clickUrl"
        case rewardURL = "rewardUrl"
    }
}

public struct QorvyntaraMediationEntry: Codable, Sendable {
    public let provider: String
    public let placementId: String
    public let appKeyOrId: String?
    public let priority: Int
    public let ecpmFloor: Double
}

public struct QorvyntaraAdResponse: Codable, Sendable {
    public let adID: String
    public let adUnitID: String
    public let format: String
    public let creative: QorvyntaraCreative?
    public let tracking: QorvyntaraTracking
    public let isTestAd: Bool
    public let nonPersonalized: Bool?
    public let mediationWaterfall: [QorvyntaraMediationEntry]?

    enum CodingKeys: String, CodingKey {
        case adID = "adId"
        case adUnitID = "adUnitId"
        case format, creative, tracking
        case isTestAd, nonPersonalized, mediationWaterfall
    }
}

public final class QorvyntaraAds: @unchecked Sendable {
    private let configuration: QorvyntaraAdsConfiguration
    private let session: URLSession
    private var cache: [String: QorvyntaraAdResponse] = [:]
    private let cacheQueue = DispatchQueue(label: "com.qorvyntara.ads.cache")

    public init(configuration: QorvyntaraAdsConfiguration, session: URLSession = .shared) {
        self.configuration = configuration
        self.session = session
    }

    public func loadAd(_ request: QorvyntaraAdRequest) async throws -> QorvyntaraAdResponse {
        var lastError: Error = QorvyntaraAdsError.invalidResponse
        let attempts = max(1, configuration.maxRetries + 1)
        for attempt in 0..<attempts {
            do {
                return try await performAdRequest(request)
            } catch {
                lastError = error
                if attempt + 1 < attempts {
                    try? await Task.sleep(nanoseconds: UInt64(150_000_000 * (attempt + 1)))
                }
            }
        }
        throw lastError
    }

    public func trackImpression(for ad: QorvyntaraAdResponse) async throws {
        try await fireTrackingURL(ad.tracking.impressionURL)
    }

    public func trackClick(for ad: QorvyntaraAdResponse) async throws {
        try await fireTrackingURL(ad.tracking.clickURL)
    }

    public func trackReward(for ad: QorvyntaraAdResponse) async throws {
        guard let rewardURL = ad.tracking.rewardURL else { throw QorvyntaraAdsError.invalidResponse }
        try await fireTrackingURL(rewardURL)
    }

    private func fireTrackingURL(_ urlString: String) async throws {
        guard let url = URL(string: urlString) else { throw QorvyntaraAdsError.invalidResponse }
        let (_, response) = try await session.data(from: url)
        guard let http = response as? HTTPURLResponse, 200..<400 ~= http.statusCode else {
            throw URLError(.badServerResponse)
        }
    }

    private func performAdRequest(_ request: QorvyntaraAdRequest) async throws -> QorvyntaraAdResponse {
        let endpoint = configuration.apiBaseURL.appendingPathComponent("api/v1/ad/request")
        var urlRequest = URLRequest(url: endpoint)
        urlRequest.httpMethod = "POST"
        urlRequest.setValue("application/json", forHTTPHeaderField: "Content-Type")
        urlRequest.setValue(configuration.apiKey, forHTTPHeaderField: "x-api-key")
        urlRequest.setValue(configuration.appID, forHTTPHeaderField: "x-admost-app-id")
        urlRequest.setValue("ios-0.2.0", forHTTPHeaderField: "x-admost-sdk-version")
        var consentDict: [String: Any] = [
            "gdprApplies": configuration.consent.gdprApplies,
            "dpdpConsent": configuration.consent.dpdpConsent,
            "coppaChildDirected": configuration.consent.coppaChildDirected,
        ]
        if let gdprStr = configuration.consent.gdprConsentString {
            consentDict["gdprConsentString"] = gdprStr
        }
        let payload: [String: Any] = [
            "appId": configuration.appID,
            "adUnitId": request.adUnitID,
            "format": request.format,
            "testMode": configuration.testMode,
            "consent": consentDict,
        ]
        urlRequest.httpBody = try JSONSerialization.data(withJSONObject: payload)

        let (data, response) = try await session.data(for: urlRequest)
        guard let httpResponse = response as? HTTPURLResponse, 200..<300 ~= httpResponse.statusCode else {
            throw URLError(.badServerResponse)
        }
        let envelope = try JSONDecoder().decode(APIEnvelope.self, from: data)
        guard envelope.data.success || !(envelope.data.mediationWaterfall ?? []).isEmpty else {
            throw QorvyntaraAdsError.noFill
        }
        guard let ad = envelope.data.asResponse else { throw QorvyntaraAdsError.invalidResponse }
        if envelope.data.success {
            cacheQueue.sync { cache[cacheKey(for: request)] = ad }
        }
        return ad
    }

    public func cachedAd(for request: QorvyntaraAdRequest) -> QorvyntaraAdResponse? {
        cacheQueue.sync { cache[cacheKey(for: request)] }
    }

    public func clearCache() {
        cacheQueue.sync { cache.removeAll() }
    }

    private func cacheKey(for request: QorvyntaraAdRequest) -> String {
        "\(request.adUnitID):\(request.format)"
    }
}

public enum QorvyntaraAdsError: Error {
    case noFill
    case invalidResponse
}

private struct APIEnvelope: Codable {
    let data: Payload
}

private struct Payload: Codable {
    let success: Bool
    let adId: String?
    let adUnitId: String?
    let format: String?
    let creative: QorvyntaraCreative?
    let tracking: QorvyntaraTracking?
    let isTestAd: Bool?
    let nonPersonalized: Bool?
    let mediationWaterfall: [QorvyntaraMediationEntry]?

    var asResponse: QorvyntaraAdResponse? {
        guard let adUnitId, let format, let tracking else { return nil }
        return QorvyntaraAdResponse(
            adID: adId ?? "",
            adUnitID: adUnitId,
            format: format,
            creative: creative,
            tracking: tracking,
            isTestAd: isTestAd ?? false,
            nonPersonalized: nonPersonalized,
            mediationWaterfall: mediationWaterfall
        )
    }
}
