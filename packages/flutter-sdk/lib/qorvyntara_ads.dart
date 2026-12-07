library qorvyntara_ads;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

class QorvyntaraPrivacyConsent {
  const QorvyntaraPrivacyConsent({
    this.gdprApplies = false,
    this.gdprConsentString,
    this.dpdpConsent = false,
    this.coppaChildDirected = false,
  });

  final bool gdprApplies;
  final String? gdprConsentString;
  final bool dpdpConsent;
  final bool coppaChildDirected;

  Map<String, dynamic> toJson() => {
        'gdprApplies': gdprApplies,
        if (gdprConsentString != null) 'gdprConsentString': gdprConsentString,
        'dpdpConsent': dpdpConsent,
        'coppaChildDirected': coppaChildDirected,
      };
}

class QorvyntaraAdsConfig {
  const QorvyntaraAdsConfig({
    required this.apiBaseUrl,
    required this.appId,
    required this.apiKey,
    this.testMode = false,
    this.timeout = const Duration(seconds: 10),
    this.maxRetries = 2,
    this.consent = const QorvyntaraPrivacyConsent(),
  });

  final String apiBaseUrl;
  final String appId;
  final String apiKey;
  final bool testMode;
  final Duration timeout;
  final int maxRetries;
  final QorvyntaraPrivacyConsent consent;
}

class QorvyntaraAdRequest {
  const QorvyntaraAdRequest({
    required this.adUnitId,
    required this.format,
    this.country,
  });

  final String adUnitId;
  final String format;
  final String? country;
}

class QorvyntaraCreative {
  const QorvyntaraCreative({
    required this.id,
    required this.title,
    required this.assetUrl,
    this.description,
    this.landingUrl,
    this.callToAction,
  });

  factory QorvyntaraCreative.fromJson(Map<String, dynamic> json) => QorvyntaraCreative(
        id: json['id'] as String,
        title: json['title'] as String? ?? '',
        description: json['description'] as String?,
        assetUrl: json['assetUrl'] as String,
        landingUrl: json['landingUrl'] as String?,
        callToAction: json['callToAction'] as String?,
      );

  final String id;
  final String title;
  final String? description;
  final String assetUrl;
  final String? landingUrl;
  final String? callToAction;
}

class QorvyntaraMediationEntry {
  const QorvyntaraMediationEntry({
    required this.provider,
    required this.placementId,
    required this.priority,
    required this.ecpmFloor,
    this.appKeyOrId,
  });

  factory QorvyntaraMediationEntry.fromJson(Map<String, dynamic> json) => QorvyntaraMediationEntry(
        provider: json['provider'] as String,
        placementId: json['placementId'] as String,
        appKeyOrId: json['appKeyOrId'] as String?,
        priority: (json['priority'] as num?)?.toInt() ?? 10,
        ecpmFloor: (json['ecpmFloor'] as num?)?.toDouble() ?? 0.0,
      );

  final String provider;
  final String placementId;
  final String? appKeyOrId;
  final int priority;
  final double ecpmFloor;
}

class QorvyntaraAdResponse {
  const QorvyntaraAdResponse({
    required this.adId,
    required this.adUnitId,
    required this.format,
    required this.tracking,
    required this.isTestAd,
    this.nonPersonalized = false,
    this.mediationWaterfall = const [],
    this.creative,
  });

  factory QorvyntaraAdResponse.fromJson(Map<String, dynamic> json) {
    final tracking = Map<String, dynamic>.from(json['tracking'] as Map? ?? const {});
    final rawWaterfall = (json['mediationWaterfall'] as List?) ?? const [];
    return QorvyntaraAdResponse(
      adId: json['adId'] as String? ?? '',
      adUnitId: json['adUnitId'] as String,
      format: json['format'] as String,
      creative: json['creative'] is Map
          ? QorvyntaraCreative.fromJson(Map<String, dynamic>.from(json['creative'] as Map))
          : null,
      tracking: tracking.map((key, value) => MapEntry(key, value as String? ?? '')),
      isTestAd: json['isTestAd'] as bool? ?? false,
      nonPersonalized: json['nonPersonalized'] as bool? ?? false,
      mediationWaterfall: rawWaterfall
          .whereType<Map>()
          .map((e) => QorvyntaraMediationEntry.fromJson(Map<String, dynamic>.from(e)))
          .toList(),
    );
  }

  final String adId;
  final String adUnitId;
  final String format;
  final QorvyntaraCreative? creative;
  final Map<String, String> tracking;
  final bool isTestAd;
  final bool nonPersonalized;
  final List<QorvyntaraMediationEntry> mediationWaterfall;
}

class QorvyntaraAds {
  QorvyntaraAds(this.config, {HttpClient? httpClient}) : _httpClient = httpClient ?? HttpClient();

  final QorvyntaraAdsConfig config;
  final HttpClient _httpClient;
  final Map<String, QorvyntaraAdResponse> _cache = {};

  Future<QorvyntaraAdResponse> loadAd(QorvyntaraAdRequest request) async {
    Object? lastError;
    final attempts = config.maxRetries < 0 ? 1 : config.maxRetries + 1;
    for (var attempt = 0; attempt < attempts; attempt++) {
      try {
        return await _performAdRequest(request);
      } catch (err) {
        lastError = err;
        if (attempt + 1 < attempts) {
          await Future<void>.delayed(Duration(milliseconds: 150 * (attempt + 1)));
        }
      }
    }
    throw lastError ?? StateError('Ad request failed');
  }

  Future<void> trackImpression(QorvyntaraAdResponse ad) => _fireTrackingUrl(ad.tracking['impressionUrl']);
  Future<void> trackClick(QorvyntaraAdResponse ad) => _fireTrackingUrl(ad.tracking['clickUrl']);
  Future<void> trackReward(QorvyntaraAdResponse ad) => _fireTrackingUrl(ad.tracking['rewardUrl']);

  Future<void> _fireTrackingUrl(String? url) async {
    if (url == null || url.isEmpty) return;
    final req = await _httpClient.getUrl(Uri.parse(url)).timeout(config.timeout);
    final res = await req.close().timeout(config.timeout);
    await res.drain<void>();
  }

  Future<QorvyntaraAdResponse> _performAdRequest(QorvyntaraAdRequest request) async {
    final endpoint = Uri.parse('${config.apiBaseUrl.replaceFirst(RegExp(r'/+$'), '')}/api/v1/ad/request');
    final httpRequest = await _httpClient.postUrl(endpoint).timeout(config.timeout);
    httpRequest.headers
      ..contentType = ContentType.json
      ..set('x-api-key', config.apiKey)
      ..set('x-admost-app-id', config.appId)
      ..set('x-admost-sdk-version', 'flutter-0.2.0');
    httpRequest.write(jsonEncode({
      'appId': config.appId,
      'adUnitId': request.adUnitId,
      'format': request.format,
      'testMode': config.testMode,
      'consent': config.consent.toJson(),
    }));
    final response = await httpRequest.close().timeout(config.timeout);
    final rawBody = await utf8.decoder.bind(response).join();
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw StateError('Ad request failed with HTTP ${response.statusCode}');
    }
    final envelope = Map<String, dynamic>.from(jsonDecode(rawBody) as Map);
    final data = Map<String, dynamic>.from((envelope['data'] ?? envelope) as Map);
    final ad = QorvyntaraAdResponse.fromJson(data);
    if (data['success'] != true && ad.mediationWaterfall.isEmpty) {
      throw StateError(data['noFillReason'] as String? ?? 'No eligible ad');
    }
    if (data['success'] == true) {
      _cache[_cacheKey(request)] = ad;
    }
    return ad;
  }

  QorvyntaraAdResponse? cachedAd(QorvyntaraAdRequest request) => _cache[_cacheKey(request)];

  void clearCache() => _cache.clear();

  void dispose() => _httpClient.close(force: true);

  String _cacheKey(QorvyntaraAdRequest request) => '${request.adUnitId}:${request.format}';
}
