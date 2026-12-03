library qorvyntara_ads;

import 'dart:async';
import 'dart:convert';
import 'dart:io';

class QorvyntaraAdsConfig {
  const QorvyntaraAdsConfig({
    required this.apiBaseUrl,
    required this.appId,
    required this.apiKey,
    this.testMode = false,
    this.timeout = const Duration(seconds: 10),
  });

  final String apiBaseUrl;
  final String appId;
  final String apiKey;
  final bool testMode;
  final Duration timeout;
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

class QorvyntaraAdResponse {
  const QorvyntaraAdResponse({
    required this.adId,
    required this.adUnitId,
    required this.format,
    required this.tracking,
    required this.isTestAd,
    this.creative,
  });

  factory QorvyntaraAdResponse.fromJson(Map<String, dynamic> json) {
    final tracking = Map<String, dynamic>.from(json['tracking'] as Map? ?? const {});
    return QorvyntaraAdResponse(
      adId: json['adId'] as String,
      adUnitId: json['adUnitId'] as String,
      format: json['format'] as String,
      creative: json['creative'] is Map
          ? QorvyntaraCreative.fromJson(Map<String, dynamic>.from(json['creative'] as Map))
          : null,
      tracking: tracking.map((key, value) => MapEntry(key, value as String? ?? '')),
      isTestAd: json['isTestAd'] as bool? ?? false,
    );
  }

  final String adId;
  final String adUnitId;
  final String format;
  final QorvyntaraCreative? creative;
  final Map<String, String> tracking;
  final bool isTestAd;
}

class QorvyntaraAds {
  QorvyntaraAds(this.config, {HttpClient? httpClient}) : _httpClient = httpClient ?? HttpClient();

  final QorvyntaraAdsConfig config;
  final HttpClient _httpClient;
  final Map<String, QorvyntaraAdResponse> _cache = {};

  Future<QorvyntaraAdResponse> loadAd(QorvyntaraAdRequest request) async {
    final endpoint = Uri.parse('${config.apiBaseUrl.replaceFirst(RegExp(r'/+$'), '')}/api/v1/ad/request');
    final httpRequest = await _httpClient.postUrl(endpoint).timeout(config.timeout);
    httpRequest.headers
      ..contentType = ContentType.json
      ..set('x-api-key', config.apiKey)
      ..set('x-admost-app-id', config.appId)
      ..set('x-admost-sdk-version', 'flutter-0.1.0');
    httpRequest.write(jsonEncode({
      'appId': config.appId,
      'adUnitId': request.adUnitId,
      'format': request.format,
      'testMode': config.testMode,
      'consent': {'gdprApplies': false, 'dpdpConsent': false, 'coppaChildDirected': false},
    }));
    final response = await httpRequest.close().timeout(config.timeout);
    final rawBody = await utf8.decoder.bind(response).join();
    if (response.statusCode < 200 || response.statusCode >= 300) {
      throw StateError('Ad request failed with HTTP ${response.statusCode}');
    }
    final envelope = Map<String, dynamic>.from(jsonDecode(rawBody) as Map);
    final data = Map<String, dynamic>.from((envelope['data'] ?? envelope) as Map);
    if (data['success'] != true) throw StateError(data['noFillReason'] as String? ?? 'No eligible ad');
    final ad = QorvyntaraAdResponse.fromJson(data);
    _cache[_cacheKey(request)] = ad;
    return ad;
  }

  QorvyntaraAdResponse? cachedAd(QorvyntaraAdRequest request) => _cache[_cacheKey(request)];

  void clearCache() => _cache.clear();

  void dispose() => _httpClient.close(force: true);

  String _cacheKey(QorvyntaraAdRequest request) => '${request.adUnitId}:${request.format}';
}
