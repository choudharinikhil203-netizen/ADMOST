// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "QorvyntaraAds",
    platforms: [.iOS(.v15)],
    products: [
        .library(name: "QorvyntaraAds", targets: ["QorvyntaraAds"]),
    ],
    targets: [
        .target(name: "QorvyntaraAds"),
    ]
)
