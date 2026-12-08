export type DistrictName =
  | 'Muratpaşa'
  | 'Konyaaltı'
  | 'Kepez'
  | 'Lara (Muratpaşa)';

export type PackageType =
  | 'food'
  | 'petshop'
  | 'market'
  | 'flower'
  | 'other'
  | 'document'
  | 'small_box'
  | 'fragile_electronics'
  | 'large_box';

export type UrgencyType = 'standard' | 'express_vip' | 'scheduled';

export type PaymentMethod =
  | 'gonderici_odemeli'
  | 'alici_odemeli'
  | 'cash_on_delivery'
  | 'card_on_delivery'
  | 'online_credit_card'
  | 'bank_transfer';

export type DeliveryStatus =
  | 'pending_admin'     // Yönetici onayı bekliyor (Yönetim APK'sine sesli düşer)
  | 'pending_pool'      // Havuzda bekliyor (Yönetici onayladıktan sonra kurye havuzuna düşer)
  | 'courier_assigned'  // Kurye kabul etti, alış noktasına gidiyor
  | 'picked_up'         // Paket teslim alındı, varış noktasına yola çıktı
  | 'near_destination'  // Teslimat adresine yaklaştı
  | 'delivered'         // Teslim edildi
  | 'cancelled';        // İptal edildi

export type UserRole = 'customer' | 'courier' | 'admin';

export interface UserAccount {
  id: string;
  name: string;
  phone: string;
  email: string;
  password?: string;
  role: UserRole;
  companyName?: string;
  district?: DistrictName;
  neighborhood?: string;
  address?: string;
  avatarUrl?: string;
  createdAt: string;
  totalOrders?: number;
  totalEarnings?: number;
  isOnline?: boolean;
  vehicleType?: string;
}

export interface LocationInfo {
  district: DistrictName;
  neighborhood: string;
  addressDetail: string;
  contactName: string;
  contactPhone: string;
  contactEmail?: string;
  buildingNo?: string;
  lat: number;
  lng: number;
}

export interface CourierInfo {
  id: string;
  name: string;
  phone: string;
  email?: string;
  district?: DistrictName;
  photoUrl?: string;
  rating: number;
  totalDeliveries: number;
  currentLat?: number;
  currentLng?: number;
}

export interface DeliveryRequest {
  id: string;
  trackingCode: string; // e.g. "ANT-4821"
  createdAt: string;
  updatedAt: string;
  approvedAt?: string;
  
  // Sender User info (if logged in)
  senderUserId?: string;
  isGuestOrder?: boolean;
  isVoiceOrder?: boolean;
  
  // Locations
  sender: LocationInfo;
  receiver: LocationInfo;
  
  // Details
  packageType: PackageType;
  packageName: string;
  packageWeightKg: number;
  noteForCourier?: string;
  
  // Service
  urgency: UrgencyType;
  scheduledTime?: string;
  
  // Pricing & Distance
  estimatedDistanceKm: number;
  estimatedDurationMins: number;
  price: number;
  courierEarnings: number;
  tipAmount?: number;
  priceUpdatedAt?: string;
  priceBoostCount?: number;
  paymentMethod: PaymentMethod;
  isPaid: boolean;
  
  // Status & Courier
  status: DeliveryStatus;
  assignedCourier?: CourierInfo;
  courier?: CourierInfo;
  acceptedAt?: string; // Timestamp when courier accepted the order
  deliveryReminderSentAt?: string; // Timestamp when 30min delivery reminder was sent/displayed
  pickupTime?: string;
  deliveryTime?: string;
  deliveryCode?: string; // Optional confirmation code
  
  // Rating
  customerRating?: number;
  customerFeedback?: string;

  // Email Notification
  emailDispatched?: boolean;
  emailDispatchedAt?: string;
  adminEmailDispatched?: boolean;
  adminEmailDispatchedAt?: string;
  forceDispatchEmail?: boolean;
}

export interface DistrictData {
  name: DistrictName;
  popularNeighborhoods: string[];
  centerCoordinates: { lat: number; lng: number };
  basePriceExtra: number;
}

export interface EmailLogItem {
  id: string;
  timestamp: string;
  orderId?: string;
  trackingCode?: string;
  recipients: string[];
  subject: string;
  status: 'sent' | 'simulated' | 'failed';
  error?: string;
  summary: string;
}

export interface VisitorRecord {
  id: string;
  timestamp: string;
  path: string;
  deviceType: 'mobile' | 'desktop' | 'tablet';
  referrer?: string;
  isUnique: boolean;
}

export interface VisitorStats {
  totalVisits: number;
  uniqueVisitors: number;
  todayVisits: number;
  todayDate: string;
  lastVisitAt: string;
  activeNow?: number;
  recentVisitors: VisitorRecord[];
}
