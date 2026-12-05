import '../../../core/utils/term.dart';
import '../../../core/api/api_models.dart';
import '../../../core/models/ai.dart';
import '../../../core/models/privacy.dart';
import '../../../core/utils/ai_terms.dart';

/// Mirrors `frontend/src/app/faculty/settings/settings-config.ts`.
///
/// Pure definitions, derivations, and validation for the institution settings
/// tabs. Every range echoes the backend `SettingsService` so the client never
/// posts a value the server would reject.

enum SettingsTab {
  institution('institution', 'Institution'),
  sessions('sessions', 'Sessions & attendance'),
  accounts('accounts', 'Accounts & access'),
  ai('ai', 'AI Assistant'),
  system('system', 'System'),
  privacy('privacy', 'Privacy (RA 10173)');

  const SettingsTab(this.id, this.label);

  final String id;
  final String label;

  static SettingsTab? tryParse(String? value) {
    for (final tab in values) {
      if (tab.id == value) return tab;
    }
    return null;
  }
}

const SettingsTab defaultSettingsTab = SettingsTab.institution;

SettingsTab resolveSettingsTab(String? value) =>
    SettingsTab.tryParse(value) ?? defaultSettingsTab;

enum SettingFieldType { text, number, datetimeLocal, textarea }

class SettingFieldDef {
  const SettingFieldDef({
    required this.key,
    required this.tab,
    required this.label,
    required this.type,
    required this.defaultValue,
    required this.caption,
    this.min,
    this.max,
    this.optional = false,
    this.placeholder,
  });

  final String key;
  final SettingsTab tab;
  final String label;
  final SettingFieldType type;
  final String defaultValue;
  final String caption;
  final int? min;
  final int? max;
  final bool optional;
  final String? placeholder;
}

class SettingSwitchDef {
  const SettingSwitchDef({
    required this.key,
    required this.tab,
    required this.label,
    required this.caption,
    required this.defaultValue,
  });

  final String key;
  final SettingsTab tab;
  final String label;
  final String caption;
  final bool defaultValue;
}

const List<SettingFieldDef> settingFields = <SettingFieldDef>[
  SettingFieldDef(
    key: 'institution_name',
    tab: SettingsTab.institution,
    label: 'Institution name',
    type: SettingFieldType.text,
    defaultValue: 'Your Institution',
    caption: 'Used as the header on generated master-list exports.',
  ),
  SettingFieldDef(
    key: 'current_term',
    tab: SettingsTab.institution,
    label: 'Current term',
    type: SettingFieldType.text,
    defaultValue: '',
    optional: true,
    placeholder: 'e.g. 1st Semester AY 2026-2027',
    caption:
        'Lists open on this term. Leave empty to use the newest term that has '
        'classes.',
  ),
  SettingFieldDef(
    key: 'form_academic_head_name',
    tab: SettingsTab.institution,
    label: 'Head of Academic Programs (name)',
    type: SettingFieldType.text,
    defaultValue: '',
    optional: true,
    placeholder: 'e.g. Dr. Maria B. Santos',
    caption:
        'Printed as the reviewer on monitoring forms. Leave empty for a blank '
        'line to write on.',
  ),
  SettingFieldDef(
    key: 'form_campus_director_name',
    tab: SettingsTab.institution,
    label: 'Campus Director (name)',
    type: SettingFieldType.text,
    defaultValue: '',
    optional: true,
    placeholder: 'e.g. Dr. Pedro C. Reyes',
    caption:
        'Printed as the approver on the monthly monitoring form. Leave empty '
        'for a blank line to write on.',
  ),
  SettingFieldDef(
    key: 'default_geofence_radius_meters',
    tab: SettingsTab.sessions,
    label: 'Default geofence radius (meters)',
    type: SettingFieldType.number,
    defaultValue: '40',
    min: 10,
    max: 500,
    caption:
        'Session prefill — professors can still adjust the radius before '
        'activating.',
  ),
  SettingFieldDef(
    key: 'default_qr_validity_minutes',
    tab: SettingsTab.sessions,
    label:
        'Face to face: grace period, minutes counted present (student '
        'handbook)',
    type: SettingFieldType.number,
    defaultValue: '15',
    min: 1,
    max: 15,
    caption:
        'Counted from the moment the professor actually starts the QR, not '
        'the scheduled time. Students who scan within this time are present.',
  ),
  SettingFieldDef(
    key: 'default_grace_period_minutes',
    tab: SettingsTab.sessions,
    label:
        'Face to face: considered absent after (minutes late after the '
        'grace period)',
    type: SettingFieldType.number,
    defaultValue: '15',
    min: 0,
    max: 60,
    caption:
        'After the present time, scans count as late for this long; then '
        'check-in closes and the rest are absent. 0 closes check-in right '
        'away.',
  ),
  SettingFieldDef(
    key: 'default_online_checkpoint_minutes',
    tab: SettingsTab.sessions,
    label: 'Online class: minutes each QR stays open',
    type: SettingFieldType.number,
    defaultValue: '10',
    min: 1,
    max: 60,
    caption:
        'Online classes have a start-of-class and an end-of-class QR. Each '
        'stays open this long from when it is started.',
  ),
  SettingFieldDef(
    key: 'default_online_start_grace_minutes',
    tab: SettingsTab.sessions,
    label:
        'Online class: considered absent after (minutes late after the '
        'start QR timer)',
    type: SettingFieldType.number,
    defaultValue: '0',
    min: 0,
    max: 30,
    caption:
        'Scans of the start-of-class QR after its timer count as late for '
        'this long. 0 means no late window.',
  ),
  SettingFieldDef(
    key: 'enrollment_code_expiry_days',
    tab: SettingsTab.sessions,
    label: 'Enrollment code expiry (days)',
    type: SettingFieldType.number,
    defaultValue: '14',
    min: 1,
    max: 90,
    caption:
        'Section enrollment — codes stop accepting students after this many '
        'days.',
  ),
  SettingFieldDef(
    key: 'attendance_min_rate_percent',
    tab: SettingsTab.sessions,
    label: 'Minimum attendance rate (%)',
    type: SettingFieldType.number,
    defaultValue: '75',
    min: 0,
    max: 100,
    caption:
        'Standing threshold — students below this rate are flagged on their '
        'dashboard.',
  ),
  SettingFieldDef(
    key: 'offline_sync_accept_hours',
    tab: SettingsTab.sessions,
    label: 'Hours after class an offline check-in still counts',
    type: SettingFieldType.number,
    defaultValue: '24',
    min: 0,
    max: 168,
    caption:
        'A student who scanned in class with no internet is counted '
        'automatically if the check-in reaches the server within this many '
        'hours after the class ended. Later ones go to the professor for '
        'review. 0 sends every late one to the professor.',
  ),
  SettingFieldDef(
    key: 'attendance_edit_window_hours',
    tab: SettingsTab.sessions,
    label: 'Hours after class a professor may still correct marks',
    type: SettingFieldType.number,
    defaultValue: '24',
    min: 0,
    max: 168,
    caption:
        'After a class ends, the professor can still change marks by hand '
        'for this many hours. After that the attendance is recorded: a mark '
        'changes only when a student files a dispute or asks for an excuse, '
        'or when the professor imports a sheet for students who never '
        'checked in. 0 records it as soon as the class ends.',
  ),
  SettingFieldDef(
    key: 'request_window_days',
    tab: SettingsTab.sessions,
    label: 'Days after class a student may dispute or ask for an excuse',
    type: SettingFieldType.number,
    defaultValue: '14',
    min: 0,
    max: 365,
    caption:
        'After this many days a class can no longer be disputed or excused '
        'by the student, so old classes are not reopened after their marks '
        'are recorded. 0 means no limit.',
  ),
  SettingFieldDef(
    key: 'temporary_password_length',
    tab: SettingsTab.accounts,
    label: 'Temporary password length (characters)',
    type: SettingFieldType.number,
    defaultValue: '8',
    min: 6,
    max: 16,
    caption:
        'Length of the passwords PolyCheck makes when an account is created '
        'or a password is reset. Letters and digits only, without look-alike '
        'characters.',
  ),
  SettingFieldDef(
    key: 'temporary_password_valid_hours',
    tab: SettingsTab.accounts,
    label: 'Hours a temporary password works',
    type: SettingFieldType.number,
    defaultValue: '24',
    min: 0,
    max: 720,
    caption:
        'After this many hours an unused temporary password stops working and '
        'must be reset again. 0 means it never expires. Administrators’ own '
        'temporary passwords never expire.',
  ),
  SettingFieldDef(
    key: 'device_cooldown_hours',
    tab: SettingsTab.accounts,
    label: 'Device change cooldown (hours)',
    type: SettingFieldType.number,
    defaultValue: '2',
    min: 1,
    max: 24,
    caption:
        'After a student unregisters their mobile device, mobile logins stay '
        'locked for this many hours. Instructors can release a student sooner.',
  ),
  SettingFieldDef(
    key: 'ai_base_url',
    tab: SettingsTab.ai,
    label: 'AI endpoint base URL (optional)',
    type: SettingFieldType.text,
    defaultValue: '',
    optional: true,
    placeholder: 'https://api.commandcode.ai/provider/v1',
    caption:
        'OpenAI-compatible base URL, without /chat/completions. Command Code: '
        'https://api.commandcode.ai/provider/v1',
  ),
  SettingFieldDef(
    key: 'ai_model',
    tab: SettingsTab.ai,
    label: 'AI model name (optional)',
    type: SettingFieldType.text,
    defaultValue: '',
    optional: true,
    placeholder: 'deepseek/deepseek-v4-flash',
    caption:
        'Model ID exactly as your provider lists it. Command Code’s Claude '
        'models use a different format and do not work here.',
  ),
  SettingFieldDef(
    key: 'ai_vision_model',
    tab: SettingsTab.ai,
    label: 'Sheet reading model',
    type: SettingFieldType.text,
    defaultValue: '',
    optional: true,
    placeholder: 'A model that can read images',
    caption:
        'Must accept pictures. Test its accuracy on made-up sheets before '
        'professors rely on it.',
  ),
  SettingFieldDef(
    key: 'ai_vision_base_url',
    tab: SettingsTab.ai,
    label: 'Sheet reading base URL (optional)',
    type: SettingFieldType.text,
    defaultValue: '',
    optional: true,
    placeholder: 'Leave empty to use the assistant’s provider',
    caption:
        'Only when pictures go to a different OpenAI-compatible provider. It '
        'then needs its own key below.',
  ),
  SettingFieldDef(
    key: 'ai_daily_limit_student',
    tab: SettingsTab.ai,
    label: 'Messages per day: each student',
    type: SettingFieldType.number,
    defaultValue: '$aiDailyLimitStudentDefault',
    min: 0,
    max: aiDailyLimitMax,
    caption: '0 turns the assistant off for students.',
  ),
  SettingFieldDef(
    key: 'ai_daily_limit_teacher',
    tab: SettingsTab.ai,
    label: 'Messages per day: each professor',
    type: SettingFieldType.number,
    defaultValue: '$aiDailyLimitTeacherDefault',
    min: 0,
    max: aiDailyLimitMax,
    caption: '0 turns the assistant off for professors.',
  ),
  SettingFieldDef(
    key: 'ai_daily_limit_super_admin',
    tab: SettingsTab.ai,
    label: 'Messages per day: each super admin',
    type: SettingFieldType.number,
    defaultValue: '$aiDailyLimitSuperAdminDefault',
    min: 0,
    max: aiDailyLimitMax,
    caption:
        '0 turns the assistant off for super admins. These settings stay available.',
  ),
  SettingFieldDef(
    key: 'maintenance_message',
    tab: SettingsTab.system,
    label: 'Maintenance announcement (optional)',
    type: SettingFieldType.textarea,
    defaultValue: '',
    optional: true,
    placeholder: 'PolyCheck is undergoing scheduled server maintenance…',
    caption:
        'Shown on the branded maintenance screen. Leave blank to use the '
        'built-in copy about offline attendance preservation.',
  ),
  SettingFieldDef(
    key: 'maintenance_starts_at',
    tab: SettingsTab.system,
    label: 'Scheduled start (optional)',
    type: SettingFieldType.datetimeLocal,
    defaultValue: '',
    optional: true,
    caption:
        'Leave maintenance off and set a time: PolyCheck switches it on by '
        'itself then and clears this field.',
  ),
  SettingFieldDef(
    key: 'maintenance_until',
    tab: SettingsTab.system,
    label: 'End time (optional)',
    type: SettingFieldType.datetimeLocal,
    defaultValue: '',
    optional: true,
    caption:
        'Shown to students as the expected return. With “End automatically” '
        'on, maintenance switches itself off at this time.',
  ),
  SettingFieldDef(
    key: 'geolocation_retention_days',
    tab: SettingsTab.system,
    label: 'Geolocation retention (days)',
    type: SettingFieldType.number,
    defaultValue: '30',
    min: 7,
    max: 90,
    caption:
        'RA 10173 ephemeral-telemetry window — the nightly shredder strips '
        'stored coordinates older than this. Dispute outcomes and distances '
        'are kept.',
  ),
];

const List<SettingSwitchDef> settingSwitches = <SettingSwitchDef>[
  SettingSwitchDef(
    key: 'allow_teacher_student_provisioning',
    tab: SettingsTab.accounts,
    label: 'Allow professor student provisioning',
    caption:
        'Let professors auto-provision inactive student accounts when importing '
        'an enrollment list for a student without an account.',
    defaultValue: false,
  ),
  SettingSwitchDef(
    key: 'qr_timing_locked',
    tab: SettingsTab.sessions,
    label: 'Professors must use the school QR timing',
    caption:
        'When on, every QR uses the handbook times above and professors '
        'cannot pick other minutes. When off, the times above are only the '
        'starting choice.',
    defaultValue: false,
  ),
  SettingSwitchDef(
    key: 'allow_code_entry',
    tab: SettingsTab.sessions,
    label: 'Let professors allow typing or uploading the QR code',
    caption:
        'When on, a professor can allow students to type the class code or '
        'upload a QR photo for a class (off by default for each class). When '
        'off, students must scan the live QR, in every class.',
    defaultValue: true,
  ),
  SettingSwitchDef(
    key: 'allow_teacher_password_reset',
    tab: SettingsTab.accounts,
    label: 'Allow professor password resets',
    caption:
        'Let professors issue temporary passwords to students enrolled in their '
        'own sections. Per-professor overrides can restrict this further.',
    defaultValue: true,
  ),
  SettingSwitchDef(
    key: 'mfa_required_professors',
    tab: SettingsTab.accounts,
    label: 'Require two-step sign-in for professors',
    caption:
        'When on, every professor must connect an authenticator app before '
        'using PolyCheck. Administrators always must. Takes effect within a '
        'minute.',
    defaultValue: false,
  ),
  SettingSwitchDef(
    key: 'allow_teacher_emergency_device_unbind',
    tab: SettingsTab.accounts,
    label: 'Allow emergency device release',
    caption:
        'Let professors clear a student device binding and cooldown from the '
        'roster when a phone is lost, damaged, or borrowed.',
    defaultValue: true,
  ),
  SettingSwitchDef(
    key: 'ai_assistant_enabled',
    tab: SettingsTab.ai,
    label: 'AI assistant enabled',
    caption:
        'Master switch — turns the assistant off for the entire system. With '
        'it on, super admins always retain access.',
    defaultValue: true,
  ),
  SettingSwitchDef(
    key: 'ai_assistant_teacher_enabled',
    tab: SettingsTab.ai,
    label: 'Available to professors',
    caption:
        'Hides the assistant entry point for professors and administrators '
        'with a limited scope.',
    defaultValue: true,
  ),
  SettingSwitchDef(
    key: 'ai_assistant_student_enabled',
    tab: SettingsTab.ai,
    label: 'Available to students',
    caption: 'Hides the assistant entry point for students on web and mobile.',
    defaultValue: true,
  ),
  SettingSwitchDef(
    key: 'ai_sheet_reading_enabled',
    tab: SettingsTab.ai,
    label: 'AI reading of scanned and photographed sheets',
    caption:
        'Lets professors send a page of their attendance sheet to an AI provider '
        'while importing. Pages can show student names and numbers, so get your '
        'data protection officer’s approval first. The AI master switch must '
        'also be on.',
    defaultValue: false,
  ),
  SettingSwitchDef(
    key: 'maintenance_mode_enabled',
    tab: SettingsTab.system,
    label: 'Maintenance mode',
    caption:
        'Closes PolyCheck for students and non-designated professors. Super '
        'admins and IT coordinators stay signed in; health probes remain open.',
    defaultValue: false,
  ),
  SettingSwitchDef(
    key: 'maintenance_auto_end',
    tab: SettingsTab.system,
    label: 'End automatically at the end time',
    caption:
        'On: maintenance switches itself off at the end time. Off: someone '
        'must switch it off; IT and super admins are alerted if it stays on '
        'past the end time.',
    defaultValue: true,
  ),
];

final Map<SettingsTab, List<String>> settingsTabKeys =
    <SettingsTab, List<String>>{
      for (final tab in SettingsTab.values)
        tab: <String>[
          for (final setting in settingSwitches)
            if (setting.tab == tab) setting.key,
          for (final field in settingFields)
            if (field.tab == tab) field.key,
        ],
    };

final Map<String, String> settingDefaults = <String, String>{
  for (final field in settingFields) field.key: field.defaultValue,
  for (final setting in settingSwitches)
    setting.key: setting.defaultValue ? 'true' : 'false',
};

final Map<String, SettingFieldDef> settingFieldsByKey =
    <String, SettingFieldDef>{
      for (final field in settingFields) field.key: field,
    };

final Map<String, SettingSwitchDef> settingSwitchesByKey =
    <String, SettingSwitchDef>{
      for (final setting in settingSwitches) setting.key: setting,
    };

bool isBooleanSetting(String key) => settingSwitchesByKey.containsKey(key);

SettingsTab? settingsTabFor(String key) {
  final field = settingFieldsByKey[key];
  if (field != null) return field.tab;
  return settingSwitchesByKey[key]?.tab;
}

/// Merge API rows over documented defaults so missing rows keep their fallback.
Map<String, String> mergeSettingValues(Iterable<AppSetting> settings) {
  return <String, String>{
    ...settingDefaults,
    for (final setting in settings) setting.key: setting.value,
  };
}

List<String> unsavedKeysInTab(
  SettingsTab tab,
  Map<String, String> values,
  Map<String, String> saved,
) {
  return <String>[
    for (final key in settingsTabKeys[tab] ?? const <String>[])
      if ((values[key] ?? '') != (saved[key] ?? '')) key,
  ];
}

bool isTabDirty(
  SettingsTab tab,
  Map<String, String> values,
  Map<String, String> saved,
) => unsavedKeysInTab(tab, values, saved).isNotEmpty;

bool isTabSaveable(SettingsTab tab, Map<String, String> values) {
  for (final field in settingFields) {
    if (field.tab != tab || field.optional) continue;
    if ((values[field.key] ?? '').trim().isEmpty) return false;
  }
  return true;
}

bool isTabValid(
  SettingsTab tab,
  Map<String, String> values,
  Map<String, String> saved,
) {
  for (final key in unsavedKeysInTab(tab, values, saved)) {
    if (settingFieldsByKey[key] case final SettingFieldDef field) {
      if (validateSettingInput(field, values[key] ?? '') != null) return false;
    }
  }
  return true;
}

/// Returns a human-readable error, or null when the value is acceptable.
String? validateSettingInput(SettingFieldDef field, String raw) {
  final value = raw.trim();
  if (value.isEmpty) {
    return field.optional ? null : '${field.label} is required.';
  }
  switch (field.type) {
    case SettingFieldType.number:
      if (!RegExp(r'^\d+$').hasMatch(value)) {
        return '${field.label} must be a whole number.';
      }
      final numeric = int.tryParse(value);
      if (numeric == null) return '${field.label} must be a whole number.';
      if (field.min != null && numeric < field.min!) {
        return '${field.label} must be at least ${field.min}.';
      }
      if (field.max != null && numeric > field.max!) {
        return '${field.label} must be at most ${field.max}.';
      }
      return null;
    case SettingFieldType.datetimeLocal:
      if (value.length > 64 || DateTime.tryParse(value) == null) {
        return '${field.label} must be a valid ISO-8601 datetime or empty.';
      }
      return null;
    case SettingFieldType.text:
    case SettingFieldType.textarea:
      return _validateTextValue(field.key, value);
  }
}

String? _validateTextValue(String key, String value) {
  switch (key) {
    case 'institution_name':
      if (value.length < 2 || value.length > 150) {
        return 'Institution name must be 2–150 characters.';
      }
      return null;
    case 'current_term':
      if (value.isNotEmpty &&
          (parseTerm(value)?.key.startsWith('other:') ?? true)) {
        return 'Write the semester and school year, such as '
            '1st Semester AY 2026-2027.';
      }
      return null;
    case 'form_academic_head_name':
    case 'form_campus_director_name':
      if (value.length > 120) {
        return 'The name must be 120 characters or fewer.';
      }
      return null;
    case 'ai_base_url':
    case 'ai_vision_base_url':
      if (value.length > 500) {
        return 'Base URL must be 500 characters or fewer.';
      }
      final uri = Uri.tryParse(value);
      if (uri == null ||
          !uri.hasScheme ||
          (uri.scheme != 'https' && uri.scheme != 'http') ||
          uri.host.isEmpty) {
        return 'Enter a valid http(s) URL.';
      }
      return null;
    case 'ai_model':
    case 'ai_vision_model':
      if (value.length > 100 || RegExp(r'\s').hasMatch(value)) {
        return 'Model must be 100 characters or fewer without spaces.';
      }
      return null;
    case 'maintenance_message':
      if (value.length > 500) {
        return 'Announcement must be 500 characters or fewer.';
      }
      return null;
    default:
      if (key != 'maintenance_until' && value.length > 500) {
        return 'Value must be 500 characters or fewer.';
      }
      return null;
  }
}

/// The exact value the backend will store (trimmed + normalized).
String normalizedSettingValue(SettingFieldDef field, String raw) {
  final value = raw.trim();
  if (field.type == SettingFieldType.number) {
    final numeric = int.tryParse(value);
    return numeric == null ? value : '$numeric';
  }
  if (field.key == 'ai_base_url' || field.key == 'ai_vision_base_url') {
    return value.replaceFirst(RegExp(r'/+$'), '');
  }
  return value;
}

String? validateAiApiKey(String raw) {
  final value = raw.trim();
  if (value.isEmpty) return null;
  if (RegExp(r'\s').hasMatch(value)) {
    return 'The AI API key must not contain whitespace.';
  }
  if (value.length < 8 || value.length > 500) {
    return 'The AI API key must be 8–500 characters.';
  }
  return null;
}

// ── Maintenance trio ──

class MaintenanceTrio {
  const MaintenanceTrio({
    required this.enabled,
    required this.message,
    required this.until,
    this.untilError,
  });

  final bool enabled;
  final String message;
  final String? until;
  final String? untilError;

  String get announcementCopy =>
      message.trim().isEmpty ? defaultMaintenanceMessage : message.trim();
}

const String defaultMaintenanceMessage =
    'PolyCheck is undergoing scheduled maintenance. Attendance taken during '
    'class still works offline — your records are safely stored on this device '
    'and will sync when servers reopen.';

MaintenanceTrio maintenanceTrioFrom(Map<String, String> values) {
  final message = (values['maintenance_message'] ?? '').trim();
  final rawUntil = (values['maintenance_until'] ?? '').trim();
  String? until;
  String? error;
  if (rawUntil.isNotEmpty) {
    final parsed = DateTime.tryParse(rawUntil);
    if (parsed == null) {
      error = 'Estimated resumption must be a valid datetime.';
    } else {
      until = parsed.toIso8601String();
    }
  }
  return MaintenanceTrio(
    enabled: (values['maintenance_mode_enabled'] ?? 'false') == 'true',
    message: message,
    until: until,
    untilError: error,
  );
}

// ── Assistant status ──

enum AssistantStatusTone { ready, warning, neutral }

class AssistantStatus {
  const AssistantStatus({required this.tone, required this.message});

  final AssistantStatusTone tone;
  final String message;
}

const List<String> aiAvailabilityKeys = <String>[
  'ai_assistant_enabled',
  'ai_assistant_teacher_enabled',
  'ai_assistant_student_enabled',
];

const Map<String, String> _aiMissingLabels = <String, String>{
  'base_url': 'endpoint base URL',
  'model': 'model name',
  'api_key': 'API key',
};

String describeMissingAiConfig(AiMissingConfig missing) {
  final label = _aiMissingLabels[missing.wire];
  if (label != null) return label;
  return missing.wire.replaceAll('_', ' ');
}

AssistantStatus describeAssistantStatus({
  required Map<String, String> values,
  required Map<String, String> saved,
  required AiCapabilities? capabilities,
  bool capabilitiesLoading = false,
}) {
  final availabilityDirty = aiAvailabilityKeys.any(
    (key) => (values[key] ?? '') != (saved[key] ?? ''),
  );
  if (availabilityDirty) {
    return const AssistantStatus(
      tone: AssistantStatusTone.warning,
      message: 'Unsaved availability changes — save to apply.',
    );
  }
  if (saved['ai_assistant_enabled'] == 'false') {
    return const AssistantStatus(
      tone: AssistantStatusTone.warning,
      message: 'Disabled for everyone.',
    );
  }
  final teachersEnabled = saved['ai_assistant_teacher_enabled'] != 'false';
  final studentsEnabled = saved['ai_assistant_student_enabled'] != 'false';
  if (!teachersEnabled && !studentsEnabled) {
    return const AssistantStatus(
      tone: AssistantStatusTone.warning,
      message: 'Disabled for professors and students.',
    );
  }
  if (!teachersEnabled) {
    return const AssistantStatus(
      tone: AssistantStatusTone.warning,
      message: 'Disabled for professors.',
    );
  }
  if (!studentsEnabled) {
    return const AssistantStatus(
      tone: AssistantStatusTone.warning,
      message: 'Disabled for students.',
    );
  }
  if (capabilitiesLoading && capabilities == null) {
    return const AssistantStatus(
      tone: AssistantStatusTone.neutral,
      message: 'Checking assistant status…',
    );
  }
  if (capabilities == null) {
    return const AssistantStatus(
      tone: AssistantStatusTone.warning,
      message: 'Unable to read the assistant configuration.',
    );
  }
  if (capabilities.enabled) {
    final model = capabilities.model?.trim();
    return AssistantStatus(
      tone: AssistantStatusTone.ready,
      message: model == null || model.isEmpty
          ? 'Assistant ready.'
          : 'Assistant ready ($model).',
    );
  }
  if (capabilities.policyBlocked) {
    return const AssistantStatus(
      tone: AssistantStatusTone.warning,
      message: 'The assistant is disabled by policy.',
    );
  }
  final missing = capabilities.missing;
  if (missing.isNotEmpty) {
    final labels = missing.map(describeMissingAiConfig).join(', ');
    return AssistantStatus(
      tone: AssistantStatusTone.warning,
      message: 'Not configured — missing $labels.',
    );
  }
  return const AssistantStatus(
    tone: AssistantStatusTone.warning,
    message: 'Not configured yet — add an endpoint, model, and API key.',
  );
}

/// Consent coverage for the read-only privacy tab.
int? privacyConsentPercent(PrivacyCenterSnapshot? snapshot) {
  if (snapshot == null) return null;
  return consentCoveragePercent(
    snapshot.consent.covered,
    snapshot.consent.totalActive,
  );
}
