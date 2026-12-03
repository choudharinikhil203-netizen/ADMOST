using System;
using System.Collections;
using System.Collections.Generic;
using System.Text;
using UnityEngine;
using UnityEngine.Networking;

namespace Qorvyntara.Ads
{
    [Serializable]
    public class QorvyntaraAdsConfig
    {
        public string ApiBaseUrl;
        public string AppId;
        public string ApiKey;
        public bool TestMode;
        public int TimeoutSeconds = 10;
    }

    [Serializable]
    public class AdRequest
    {
        public string AdUnitId;
        public string Format;
        public string Country;
    }

    [Serializable]
    public class AdCreative
    {
        public string id;
        public string title;
        public string description;
        public string assetUrl;
        public string landingUrl;
        public string callToAction;
    }

    [Serializable]
    public class AdTracking
    {
        public string impressionUrl;
        public string clickUrl;
    }

    [Serializable]
    public class AdResponse
    {
        public bool success;
        public string adId;
        public string adUnitId;
        public string format;
        public AdCreative creative;
        public AdTracking tracking;
        public bool isTestAd;
        public string noFillReason;
    }

    [Serializable]
    internal class ApiEnvelope
    {
        public AdResponse data;
    }

    [Serializable]
    internal class AdRequestPayload
    {
        public string appId;
        public string adUnitId;
        public string format;
        public bool testMode;
    }

    public sealed class QorvyntaraAdsClient
    {
        private readonly QorvyntaraAdsConfig config;
        private readonly Dictionary<string, AdResponse> cache = new Dictionary<string, AdResponse>();

        public QorvyntaraAdsClient(QorvyntaraAdsConfig config)
        {
            if (config == null || string.IsNullOrWhiteSpace(config.ApiBaseUrl) || string.IsNullOrWhiteSpace(config.AppId) || string.IsNullOrWhiteSpace(config.ApiKey))
                throw new ArgumentException("API base URL, app ID, and API key are required.");
            this.config = config;
        }

        public IEnumerator LoadAd(AdRequest request, Action<AdResponse> onSuccess, Action<string> onFailure)
        {
            if (request == null || string.IsNullOrWhiteSpace(request.AdUnitId) || string.IsNullOrWhiteSpace(request.Format))
            {
                onFailure?.Invoke("Ad unit ID and format are required.");
                yield break;
            }

            var payload = new AdRequestPayload {
                appId = config.AppId,
                adUnitId = request.AdUnitId,
                format = request.Format,
                testMode = config.TestMode,
            };
            var body = Encoding.UTF8.GetBytes(JsonUtility.ToJson(payload));
            using (var webRequest = new UnityWebRequest($"{config.ApiBaseUrl.TrimEnd('/')}/api/v1/ad/request", "POST"))
            {
                webRequest.uploadHandler = new UploadHandlerRaw(body);
                webRequest.downloadHandler = new DownloadHandlerBuffer();
                webRequest.timeout = config.TimeoutSeconds;
                webRequest.SetRequestHeader("Content-Type", "application/json");
                webRequest.SetRequestHeader("x-api-key", config.ApiKey);
                webRequest.SetRequestHeader("x-admost-app-id", config.AppId);
                webRequest.SetRequestHeader("x-admost-sdk-version", "unity-0.1.0");
                yield return webRequest.SendWebRequest();

                if (webRequest.result != UnityWebRequest.Result.Success)
                {
                    onFailure?.Invoke(webRequest.error ?? "Ad request failed.");
                    yield break;
                }

                var envelope = JsonUtility.FromJson<ApiEnvelope>(webRequest.downloadHandler.text);
                var response = envelope != null ? envelope.data : null;
                if (response == null || !response.success)
                {
                    onFailure?.Invoke(response?.noFillReason ?? "No eligible ad.");
                    yield break;
                }
                cache[CacheKey(request)] = response;
                onSuccess?.Invoke(response);
            }
        }

        public bool TryGetCachedAd(AdRequest request, out AdResponse response)
        {
            return cache.TryGetValue(CacheKey(request), out response);
        }

        public void ClearCache() => cache.Clear();

        private static string CacheKey(AdRequest request) => $"{request.AdUnitId}:{request.Format}";
    }
}
