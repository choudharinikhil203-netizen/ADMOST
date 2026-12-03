import Foundation

public struct QorvyntaraAdsConfiguration: Sendable {
    public let apiBaseURL: URL
    public let appID: String
    public let apiKey: String
    public let testMode: Bool

    public init(apiBaseURL: URL, appID: String, apiKey: String, testMode: Bool = false) {
        self.apiBaseURL = apiBaseURL
        self.appID = appID
        self.apiKey = apiKey
        self.testMode = testMode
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

    enum CodingKeys: String, CodingKey {
        case impressionURL = "impressionUrl"
        case clickURL = "clickUrl"
    }
}

public struct QorvyntaraAdResponse: Codable, Sendable {
    public let adID: String
    public let adUnitID: String
    public let format: String
    public let creative: QorvyntaraCreative?
    public let tracking: QorvyntaraTracking
    public let isTestAd: Bool

    enum CodingKeys: String, CodingKey {
        case adID = "adId"
        case adUnitID = "adUnitId"
        case format, creative, tracking
        case isTestAd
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
        let endpoint = configuration.apiBaseURL.appendingPathComponent("api/v1/ad/request")
        var urlRequest = URLRequest(url: endpoint)
        urlRequest.httpMethod = "POST"
        urlRequest.setValue("application/json", forHTTPHeaderField: "Content-Type")
        urlRequest.setValue(configuration.apiKey, forHTTPHeaderField: "x-api-key")
        urlRequest.setValue(configuration.appID, forHTTPHeaderField: "x-admost-app-id")
        urlRequest.setValue("ios-0.1.0", forHTTPHeaderField: "x-admost-sdk-version")
        var payload: [String: Any] = [
            "appId": configuration.appID,
            "adUnitId": request.adUnitID,
            "format": request.format,
            "testMode": configuration.testMode,
            "consent": ["gdprApplies": false, "dpdpConsent": false, "coppaChildDirected": false],
        ]
        urlRequest.httpBody = try JSONSerialization.data(withJSONObject: payload)

        let (data, response) = try await session.data(for: urlRequest)
        guard let httpResponse = response as? HTTPURLResponse, 200..<300 ~= httpResponse.statusCode else {
            throw URLError(.badServerResponse)
        }
        let envelope = try JSONDecoder().decode(APIEnvelope.self, from: data)
        guard envelope.data.success else { throw QorvyntaraAdsError.noFill }
        guard let ad = envelope.data.asResponse else { throw QorvyntaraAdsError.invalidResponse }
        cacheQueue.sync { cache[cacheKey(for: request)] = ad }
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

    var asResponse: QorvyntaraAdResponse? {
        guard let adId, let adUnitId, let format, let tracking else { return nil }
        return QorvyntaraAdResponse(adID: adId, adUnitID: adUnitId, format: format, creative: creative, tracking: tracking, isTestAd: isTestAd ?? false)
    }
}
