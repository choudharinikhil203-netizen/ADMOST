export enum FraudRiskLevel {
  LOW = 'LOW',
  MEDIUM = 'MEDIUM',
  HIGH = 'HIGH',
  CRITICAL = 'CRITICAL'
}

export enum FraudDetectionRule {
  CLICK_SPAM = 'CLICK_SPAM',                       // Excessive clicks within short timeframe
  DUPLICATE_IMPRESSION = 'DUPLICATE_IMPRESSION',   // Repeated impression event from same device/token
  TOKEN_REPLAY = 'TOKEN_REPLAY',                   // Reusing signed event token
  SUSPICIOUS_IP_BURST = 'SUSPICIOUS_IP_BURST',     // Sudden burst of traffic from single IP
  BOT_USER_AGENT = 'BOT_USER_AGENT',               // Known automated scraping user agent
  UNREALISTIC_CTR = 'UNREALISTIC_CTR',             // CTR > 25% on non-rewarded placements
  GEO_MISMATCH = 'GEO_MISMATCH',                   // Request country deviates from token country
  HIDDEN_AD_DETECTION = 'HIDDEN_AD_DETECTION',     // Zero-size or off-screen ad presentation
  RAPID_CONVERSIONS = 'RAPID_CONVERSIONS'          // Sub-second conversions
}

export interface FraudAlert {
  id: string;
  rule: FraudDetectionRule;
  riskLevel: FraudRiskLevel;
  publisherId?: string;
  advertiserId?: string;
  appId?: string;
  adUnitId?: string;
  ipAddress?: string;
  details: Record<string, any>;
  isResolved: boolean;
  actionTaken?: 'BLOCKED' | 'FLAGGED' | 'ACCOUNT_SUSPENDED' | 'WARNING';
  createdAt: string;
}

export interface TrafficQualityScore {
  publisherId: string;
  appId: string;
  score: number; // 0 to 100
  totalRequests: number;
  validImpressions: number;
  invalidImpressions: number;
  validClicks: number;
  invalidClicks: number;
  lastCalculatedAt: string;
}
