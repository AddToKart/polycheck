export type NotificationType =
  | 'dispute_filed'
  | 'dispute_resolved'
  | 'excuse_requested'
  | 'excuse_decided'
  | 'attendance_absent'
  | 'standing_below_threshold'
  | 'account_status_changed'
  | 'password_reset'
  | 'role_changed'
  | 'key_provisioned'
  | 'device_released'
  | 'system_report_resolved'
  | 'at_risk_referral'
  | 'subject_flagged'
  | 'subject_approved'
  | 'room_reservation_cancelled'
  | 'session_cancelled'
  | 'session_rescheduled'
  | 'room_swap_requested'
  | 'room_swap_answered'
  | 'room_swapped'
  | 'mock_location_attempt'
  | 'online_class_link'
  | 'system_alert'

export interface AppNotification {
  id: string
  type: NotificationType
  title: string
  body: string
  /** In-app route the notification points to. */
  link?: string
  readAt?: string
  createdAt: string
}

export interface NotificationReadInput {
  ids?: string[]
  all?: boolean
}

export interface PushTokenInput {
  token: string
  platform: 'expo'
}
