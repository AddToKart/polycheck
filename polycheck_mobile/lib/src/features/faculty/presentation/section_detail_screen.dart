import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/polycheck_core.dart';
import '../data/faculty_logic.dart';
import '../data/session_wizard.dart';
import 'widgets/attendance_report_sheet.dart';
import 'widgets/document_format_sheet.dart';
import 'widgets/faculty_shell.dart';
import 'widgets/section_import_sheet.dart';
import 'widgets/president_permission_tile.dart';

const int _rosterPageSize = 10;

/// Section detail: roster, enrollment code, officers, enroll/remove, imports.
class SectionDetailScreen extends ConsumerStatefulWidget {
  const SectionDetailScreen({super.key, required this.sectionId});

  final String sectionId;

  @override
  ConsumerState<SectionDetailScreen> createState() =>
      _SectionDetailScreenState();
}

class _SectionDetailScreenState extends ConsumerState<SectionDetailScreen> {
  bool _loading = true;
  String? _error;
  Section? _section;
  Subject? _subject;
  List<SectionStudent> _students = const <SectionStudent>[];
  List<SectionRole> _roles = const <SectionRole>[];
  List<SessionPermission> _permissions = const <SessionPermission>[];
  final TextEditingController _search = TextEditingController();
  int _page = 1;
  int _tab = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = _section == null;
      _error = null;
    });
    try {
      final section = await ref
          .read(sectionsApiProvider)
          .getSection(widget.sectionId);
      // An archived subject opens on its archive screen; nothing here can change.
      if (section.subjectArchivedAt != null) {
        if (mounted) {
          context.pushReplacement('/faculty/subjects/${section.subjectId}');
        }
        return;
      }
      final results = await Future.wait<Object?>(<Future<Object?>>[
        ref.read(subjectsApiProvider).getSubject(section.subjectId),
        ref.read(sectionsApiProvider).getSectionStudents(section.id),
        ref.read(sectionsApiProvider).getSectionRoles(section.id),
        // The permission line is extra detail; the section still loads without it.
        ref
            .read(sectionsApiProvider)
            .getActiveSessionPermissions(section.id)
            .catchError((Object _) => const <SessionPermission>[]),
      ]);
      if (!mounted) return;
      setState(() {
        _section = section;
        _subject = results[0] as Subject?;
        _students = (results[1] as List<SectionStudent>?) ?? const [];
        _roles = (results[2] as List<SectionRole>?) ?? const [];
        _permissions = (results[3] as List<SessionPermission>?) ?? const [];
        _loading = false;
      });
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = error.message;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _error = 'Unable to load the section: $error';
      });
    }
  }

  Future<void> _copyCode() async {
    final code = _section?.enrollmentCode;
    if (code == null || code.isEmpty) return;
    await copyToClipboard(context, code, label: 'Enrollment code copied.');
  }

  /// Sends the code with how to use it through the share menu (Messenger,
  /// SMS, email...).
  Future<void> _shareCode() async {
    final section = _section;
    final code = section?.enrollmentCode;
    if (section == null || code == null || code.isEmpty) return;
    await sharePlainText(
      context,
      enrollmentShareText(
        subjectName: _subject?.name,
        sectionLabel: formatSectionHeading(
          section: section.section,
          course: section.course,
        ),
        code: code,
        expiry: section.enrollmentCodeExpiry,
      ),
      subject: 'PolyCheck enrollment code',
    );
  }

  /// The code filling the screen, to project or show the class.
  Future<void> _showCodeFullscreen() async {
    final section = _section;
    final code = section?.enrollmentCode;
    if (section == null || code == null || code.isEmpty) return;
    await showGeneralDialog<void>(
      context: context,
      barrierDismissible: true,
      barrierLabel: 'Close enrollment code',
      pageBuilder: (dialogContext, animation, secondaryAnimation) =>
          EnrollmentCodeFullscreen(
            code: code,
            subjectName: _subject?.name,
            sectionLabel: formatSectionHeading(
              section: section.section,
              course: section.course,
            ),
            expiry: section.enrollmentCodeExpiry,
            onCopy: _copyCode,
            onShare: _shareCode,
          ),
    );
  }

  Future<void> _resetCode() async {
    final section = _section;
    if (section == null) return;
    final confirmed = await showFacultyConfirm(
      context,
      title: 'Reset enrollment code?',
      message:
          'The current code stops working immediately. Students who already '
          'enrolled stay enrolled.',
      confirmLabel: 'Reset code',
    );
    if (!confirmed) return;
    try {
      final result = await ref
          .read(sectionsApiProvider)
          .resetEnrollmentCode(section.id);
      if (!mounted) return;
      setState(() {
        _section = _section!.copyWith(enrollmentCode: result.enrollmentCode);
      });
      CampusToast.showIn(
        context,
        'New enrollment code: ${result.enrollmentCode}',
        tone: CampusToastTone.success,
      );
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    }
  }

  Future<void> _disableCode() async {
    final section = _section;
    if (section == null) return;
    final confirmed = await showFacultyConfirm(
      context,
      title: 'Disable enrollment code?',
      message:
          'Students will no longer be able to self-enroll with a code. You can '
          'reset the code to create a new one later.',
      confirmLabel: 'Disable',
      destructive: true,
    );
    if (!confirmed) return;
    try {
      await ref.read(sectionsApiProvider).disableEnrollmentCode(section.id);
      if (!mounted) return;
      setState(() {
        _section = _section!.copyWith(enrollmentCode: null);
      });
      CampusToast.showIn(
        context,
        'Enrollment code disabled.',
        tone: CampusToastTone.success,
      );
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    }
  }

  Future<void> _removeStudent(SectionStudent entry) async {
    final confirmed = await showFacultyConfirm(
      context,
      title: 'Remove ${entry.student.fullName}?',
      message:
          'This removes the student from this section. A removed student '
          'cannot re-enroll with the code until you add them back manually.',
      confirmLabel: 'Remove',
      destructive: true,
    );
    if (!confirmed) return;
    try {
      await ref
          .read(sectionsApiProvider)
          .removeStudentFromSection(widget.sectionId, entry.student.id);
      if (!mounted) return;
      CampusToast.showIn(
        context,
        '${entry.student.fullName} removed from the section.',
        tone: CampusToastTone.success,
      );
      await _load();
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    }
  }

  Future<void> _openEnrollStudent() async {
    final sections = ref.read(sectionsApiProvider);
    final selected = await showModalBottomSheet<EnrollCandidate>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      backgroundColor: BrandTheme.of(context).surface,
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.zero),
      builder: (sheetContext) => EnrollStudentSheet(
        search: (query) =>
            sections.getEnrollCandidates(widget.sectionId, query),
      ),
    );
    if (selected == null || !mounted) return;
    // The server looks the student up by account id, not by student number.
    final input = EnrollStudentInput(
      sectionId: widget.sectionId,
      studentId: selected.id,
      studentName: selected.fullName,
    );
    try {
      try {
        await ref.read(sectionsApiProvider).enrollStudent(input);
      } on ApiRequestError catch (error) {
        // A student of another program is added only when the professor says so.
        if (error.code != 'student_program_mismatch' || !mounted) rethrow;
        final confirmed = await showFacultyConfirm(
          context,
          title: 'Add ${selected.fullName} anyway?',
          message: error.message,
          confirmLabel: 'Add anyway',
        );
        if (!confirmed) return;
        await ref
            .read(sectionsApiProvider)
            .enrollStudent(input, allowDifferentProgram: true);
      }
      if (!mounted) return;
      CampusToast.showIn(
        context,
        '${selected.fullName} enrolled.',
        tone: CampusToastTone.success,
      );
      await _load();
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    }
  }

  Future<void> _openRoleDialog() async {
    if (_students.isEmpty) {
      CampusToast.showIn(
        context,
        'Enroll students before assigning an officer role.',
        tone: CampusToastTone.warning,
      );
      return;
    }
    final assignment =
        await showCampusDialog<({SectionRoleType role, User student})>(
          context,
          title: 'Assign section officer',
          actionBuilders: [
            (dialogContext) => TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(),
              child: const Text('Cancel'),
            ),
          ],
          child: _RoleAssignmentForm(
            roles: _roles,
            students: _students
                .map((row) => row.student)
                .toList(growable: false),
          ),
        );
    if (assignment == null) return;
    try {
      await ref
          .read(sectionsApiProvider)
          .assignSectionRole(
            widget.sectionId,
            assignment.student.id,
            assignment.role,
          );
      if (!mounted) return;
      CampusToast.showIn(
        context,
        '${assignment.student.fullName} assigned as '
        '${assignment.role == SectionRoleType.president ? 'President' : 'QAC'}.',
        tone: CampusToastTone.success,
      );
      await _load();
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    }
  }

  SessionPermission? _permissionFor(String studentId) {
    final now = DateTime.now().toUtc();
    for (final permission in _permissions) {
      final expires = DateTime.tryParse(permission.expiresAt)?.toUtc();
      if (permission.studentId == studentId &&
          permission.isActive &&
          expires != null &&
          expires.isAfter(now)) {
        return permission;
      }
    }
    return null;
  }

  Future<void> _grantPermission(SectionRole role) async {
    final choice = await askPermission(context, role.studentName);
    if (choice == null || !mounted) return;
    try {
      await ref
          .read(sectionsApiProvider)
          .grantSessionPermission(
            role.sectionId,
            role.studentId,
            durationHours: choice.hours,
            sessionLimit: choice.sessions,
          );
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Permission given: ${choice.sessions} session'
        '${choice.sessions == 1 ? '' : 's'} for ${choice.hours} hours.',
        tone: CampusToastTone.success,
      );
      await _load();
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    }
  }

  Future<void> _revokePermission(SectionRole role) async {
    final confirmed = await showFacultyConfirm(
      context,
      title: 'Revoke the permission?',
      message:
          '${role.studentName} can no longer create sessions, or start the '
          'ones they created.',
      confirmLabel: 'Revoke',
      destructive: true,
    );
    if (!confirmed || !mounted) return;
    try {
      await ref
          .read(sectionsApiProvider)
          .revokeSessionPermission(role.sectionId, role.studentId);
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Permission revoked.',
        tone: CampusToastTone.success,
      );
      await _load();
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    }
  }

  Future<void> _removeRole(SectionRole role) async {
    final president = role.role == SectionRoleType.president;
    final confirmed = await showFacultyConfirm(
      context,
      title: president ? 'Remove the president?' : 'Remove this QAC?',
      message: president
          ? '${role.studentName} stops being class president, and their '
                'session permission ends too.'
          : '${role.studentName} can no longer add or compile class photos.',
      confirmLabel: 'Remove',
      destructive: true,
    );
    if (!confirmed || !mounted) return;
    try {
      await ref
          .read(sectionsApiProvider)
          .removeSectionRole(role.sectionId, role.studentId, role.role);
      if (!mounted) return;
      CampusToast.showIn(
        context,
        'Role removed.',
        tone: CampusToastTone.success,
      );
      await _load();
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    }
  }

  Future<void> _downloadMasterList() async {
    final choice = await showDocumentFormatSheet(
      context,
      title: 'Master list',
      description: 'The students enrolled in this class: number, name, course.',
    );
    if (choice == null || !mounted) return;
    await _share(
      () => ref
          .read(docsApiProvider)
          .masterList(widget.sectionId, format: choice.format),
    );
  }

  Future<void> _downloadClassRecord() async {
    final choice = await showDocumentFormatSheet(
      context,
      title: 'Class record',
      description: 'The official grading sheet for the whole term.',
      chooseColumns: true,
    );
    if (choice == null || !mounted) return;
    await _share(
      () => ref
          .read(docsApiProvider)
          .classRecord(
            widget.sectionId,
            format: choice.format,
            layout: choice.layout,
          ),
    );
  }

  Future<void> _share(Future<DocumentDownload> Function() make) async {
    try {
      final download = await make();
      if (!mounted) return;
      await shareDownload(context, download);
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    }
  }

  /// Section attendance report over a chosen range: per-date rows and each
  /// student's attendance calculations, as CSV or PDF.
  Future<void> _openAttendanceReport(Section section) async {
    final choice = await showAttendanceReportSheet(
      context,
      sectionId: section.id,
    );
    if (choice == null || !mounted) return;
    try {
      final download = await ref
          .read(docsApiProvider)
          .sectionAttendance(
            section.id,
            format: choice.format,
            range: choice.range,
            options: choice.options,
          );
      if (!mounted) return;
      await shareDownload(context, download);
    } on ApiRequestError catch (error) {
      if (!mounted) return;
      CampusToast.showIn(context, error.message, tone: CampusToastTone.error);
    }
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final section = _section;
    final query = _search.text.trim().toLowerCase();
    final filtered = query.isEmpty
        ? _students
        : _students
              .where(
                (row) =>
                    row.student.fullName.toLowerCase().contains(query) ||
                    (row.student.studentId ?? '').toLowerCase().contains(query),
              )
              .toList(growable: false);
    final totalPages = filtered.isEmpty
        ? 1
        : ((filtered.length - 1) ~/ _rosterPageSize) + 1;
    final safePage = _page.clamp(1, totalPages);
    final pageRows = filtered
        .skip((safePage - 1) * _rosterPageSize)
        .take(_rosterPageSize)
        .toList(growable: false);
    final roleByStudent = <String, Set<SectionRoleType>>{};
    for (final role in _roles) {
      roleByStudent
          .putIfAbsent(role.studentId, () => <SectionRoleType>{})
          .add(role.role);
    }

    return FacultyScaffold(
      title: section == null
          ? 'Section'
          : formatSectionHeading(
              section: section.section,
              course: section.course,
            ),
      subtitle: _subject == null
          ? null
          : '${_subject!.name} · ${_subject!.code}',
      showDefaultActions: false,
      body: _loading
          ? const FacultyLoading(label: 'Loading section.')
          : _error != null && section == null
          ? FacultyError(message: _error!, onRetry: _load)
          : FacultyPageBody(
              refresh: _load,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // The one thing a professor comes here to do, first.
                  CampusButton(
                    key: const ValueKey<String>('section-create-session'),
                    label: 'Create Session',
                    icon: Icons.add,
                    onPressed: () => context.push(
                      '/faculty/sessions/create?sectionId='
                      '${Uri.encodeComponent(section!.id)}',
                    ),
                  ),
                  const SizedBox(height: 8),
                  CampusButton(
                    label: 'View class meetings',
                    icon: Icons.qr_code_2,
                    variant: CampusButtonVariant.outline,
                    onPressed: () => context.push(
                      '/faculty/sessions?sectionId='
                      '${Uri.encodeComponent(section!.id)}',
                    ),
                  ),
                  const SizedBox(height: 14),
                  SummaryTiles(figures: _figures(section!)),
                  const SizedBox(height: 14),
                  CampusCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Wrap(
                          spacing: 6,
                          runSpacing: 6,
                          children: [
                            if (section.room.trim().isNotEmpty)
                              FacultyPill(
                                label: section.room,
                                icon: Icons.meeting_room_outlined,
                              ),
                            if (section.semester.isNotEmpty)
                              FacultyPill(label: section.semester),
                            if (section.course != null &&
                                section.course!.trim().isNotEmpty)
                              FacultyPill(
                                label: campusCourseName(section.course),
                              ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        for (final slot in scheduleSlotsForSection(section))
                          Text(
                            slotLabel(slot),
                            style: Theme.of(context).textTheme.bodySmall
                                ?.copyWith(color: tokens.muted),
                          ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),
                  FacultyTabs(
                    labels: const ['Students', 'Documents', 'Officers'],
                    selectedIndex: _tab,
                    onSelected: (index) => setState(() => _tab = index),
                  ),
                  const SizedBox(height: 12),
                  if (_tab == 1) ..._documents(section),
                  if (_tab == 2) ...[
                    CampusCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  'Section officers',
                                  style: Theme.of(context).textTheme.titleSmall
                                      ?.copyWith(fontWeight: FontWeight.w600),
                                ),
                              ),
                              TextButton.icon(
                                onPressed: _openRoleDialog,
                                icon: const Icon(Icons.add, size: 16),
                                label: const Text('Assign'),
                              ),
                            ],
                          ),
                          if (_roles.isEmpty)
                            Text(
                              'No officers assigned. Presidents can create '
                              'sessions; QAC members can upload proof of class.',
                              style: Theme.of(context).textTheme.bodySmall
                                  ?.copyWith(color: tokens.muted),
                            )
                          else
                            Wrap(
                              spacing: 6,
                              runSpacing: 6,
                              children: [
                                for (final role in _roles)
                                  InputChip(
                                    label: Text(
                                      '${role.role == SectionRoleType.president ? 'President' : 'QAC'} · '
                                      '${role.studentName}',
                                    ),
                                    onDeleted: () => _removeRole(role),
                                    deleteIcon: const Icon(
                                      Icons.close,
                                      size: 14,
                                    ),
                                    backgroundColor: tokens.campus,
                                    shape: const RoundedRectangleBorder(
                                      borderRadius: BorderRadius.zero,
                                    ),
                                  ),
                              ],
                            ),
                          for (final role in _roles)
                            if (role.role == SectionRoleType.president)
                              PresidentPermissionTile(
                                studentName: role.studentName,
                                permission: _permissionFor(role.studentId),
                                onGrant: () => _grantPermission(role),
                                onRevoke: () => _revokePermission(role),
                              ),
                        ],
                      ),
                    ),
                  ],
                  if (_tab == 0) ...[
                    TitledPanel(
                      title: 'Enrollment code',
                      description: 'Students join this section with it.',
                      child: _EnrollmentCodeRow(
                        code: section.enrollmentCode,
                        expiry: section.enrollmentCodeExpiry,
                        onCopy: _copyCode,
                        onShare: _shareCode,
                        onFullscreen: _showCodeFullscreen,
                        onReset: _resetCode,
                        onDisable: _disableCode,
                      ),
                    ),
                    const SizedBox(height: 8),
                    CampusButton(
                      label: 'Import students from a master list',
                      icon: Icons.upload_file,
                      variant: CampusButtonVariant.outline,
                      onPressed: () => showSectionImportSheet(
                        context,
                        sectionId: section.id,
                        sectionLabel: formatSectionHeading(
                          section: section.section,
                          course: section.course,
                        ),
                        onCompleted: _load,
                      ),
                    ),
                    const SizedBox(height: 14),
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            'Roster (${filtered.length})',
                            style: Theme.of(context).textTheme.titleSmall
                                ?.copyWith(fontWeight: FontWeight.w600),
                          ),
                        ),
                        TextButton.icon(
                          onPressed: _openEnrollStudent,
                          icon: const Icon(Icons.person_add_alt_1, size: 16),
                          label: const Text('Enroll'),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    CampusTextField(
                      controller: _search,
                      hint: 'Search name or student number',
                      prefixIcon: Icons.search,
                      onChanged: (_) => setState(() => _page = 1),
                    ),
                    const SizedBox(height: 8),
                    if (pageRows.isEmpty)
                      FacultyEmptyState(
                        icon: Icons.people_outline,
                        title: _students.isEmpty
                            ? 'No students enrolled yet'
                            : 'No students match the search',
                        message: _students.isEmpty
                            ? 'Share the enrollment code or enroll students '
                                  'manually.'
                            : null,
                      )
                    else
                      for (final entry in pageRows)
                        Padding(
                          padding: const EdgeInsets.only(bottom: 6),
                          child: CampusCard(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 12,
                              vertical: 10,
                            ),
                            onTap: () => context.push(
                              '/faculty/students/${entry.student.id}'
                              '?sectionId=${Uri.encodeComponent(widget.sectionId)}',
                            ),
                            child: Row(
                              children: [
                                NameMonogram(entry.student.fullName, size: 36),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        entry.student.fullName,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: Theme.of(context)
                                            .textTheme
                                            .bodyMedium
                                            ?.copyWith(
                                              fontWeight: FontWeight.w600,
                                            ),
                                      ),
                                      Text(
                                        entry.student.studentId ?? '',
                                        style: Theme.of(context)
                                            .textTheme
                                            .bodySmall
                                            ?.copyWith(color: tokens.muted),
                                      ),
                                    ],
                                  ),
                                ),
                                if (entry.isRetake)
                                  Padding(
                                    padding: const EdgeInsets.only(left: 4),
                                    child: FacultyPill(
                                      label: 'RETAKE',
                                      background: tokens.surface,
                                      foreground: tokens.isDark
                                          ? tokens.gold
                                          : tokens.maroon,
                                      border: tokens.gold,
                                    ),
                                  ),
                                if (entry.differentProgram)
                                  Padding(
                                    padding: const EdgeInsets.only(left: 4),
                                    child: FacultyPill(
                                      label: 'OTHER PROGRAM',
                                      background: tokens.surface,
                                      foreground: tokens.isDark
                                          ? tokens.gold
                                          : tokens.maroon,
                                      border: tokens.maroon,
                                    ),
                                  ),
                                for (final role
                                    in roleByStudent[entry.student.id] ??
                                        const <SectionRoleType>{})
                                  Padding(
                                    padding: const EdgeInsets.only(left: 4),
                                    child: FacultyPill(
                                      label: role == SectionRoleType.president
                                          ? 'PRES'
                                          : 'QAC',
                                      background: tokens.gold,
                                      foreground: tokens.deepMaroon,
                                      border: tokens.gold,
                                    ),
                                  ),
                                const SizedBox(width: 6),
                                Text(
                                  'P${entry.attendance.present} '
                                  'L${entry.attendance.late} '
                                  'A${entry.attendance.absent}',
                                  style: Theme.of(context).textTheme.bodySmall
                                      ?.copyWith(color: tokens.muted),
                                ),
                                IconButton(
                                  tooltip: 'Remove from section',
                                  onPressed: () => _removeStudent(entry),
                                  icon: Icon(
                                    Icons.person_remove_outlined,
                                    size: 18,
                                    color: tokens.muted,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                    if (totalPages > 1)
                      Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          IconButton(
                            tooltip: 'Previous page',
                            onPressed: safePage == 1
                                ? null
                                : () => setState(() => _page = safePage - 1),
                            icon: const Icon(Icons.chevron_left),
                          ),
                          Text('Page $safePage of $totalPages'),
                          IconButton(
                            tooltip: 'Next page',
                            onPressed: safePage == totalPages
                                ? null
                                : () => setState(() => _page = safePage + 1),
                            icon: const Icon(Icons.chevron_right),
                          ),
                        ],
                      ),
                  ],
                ],
              ),
            ),
    );
  }

  List<SummaryFigure> _figures(Section section) {
    var present = 0;
    var late = 0;
    var absent = 0;
    for (final row in _students) {
      present += row.attendance.present;
      late += row.attendance.late;
      absent += row.attendance.absent;
    }
    final counted = present + late + absent;
    return [
      SummaryFigure(
        'Attendance rate',
        counted == 0 ? '—' : '${((present + late) * 100 / counted).round()}%',
        caption: counted == 0
            ? 'No marks yet'
            : '${present + late} of $counted marks attended',
        icon: Icons.percent,
        hero: true,
      ),
      SummaryFigure(
        'Students',
        '${section.studentCount}',
        icon: Icons.people_outline,
      ),
      SummaryFigure('Late marks', '$late', icon: Icons.schedule),
    ];
  }

  /// Each document says what it is for and what is inside it.
  List<Widget> _documents(Section section) {
    final id = Uri.encodeComponent(section.id);
    Widget action(
      String label,
      IconData icon,
      VoidCallback onPressed, {
      Key? key,
    }) =>
        CampusButton(key: key, label: label, icon: icon, onPressed: onPressed);
    return [
      const PartHeading('Download documents'),
      const SizedBox(height: 8),
      DocumentCard(
        title: 'Attendance report',
        description: 'Who attended each class in a period you choose.',
        icon: Icons.assessment_outlined,
        contains: const [
          'One row for each student, one column for each class',
          'Totals and attendance rate per student',
          'Online classes are shaded',
        ],
        child: action(
          'Choose the period and export',
          Icons.download_outlined,
          () => _openAttendanceReport(section),
          key: const ValueKey<String>('section-attendance-report'),
        ),
      ),
      const SizedBox(height: 10),
      DocumentCard(
        title: 'Class record',
        description: 'The official grading sheet for the whole term.',
        icon: Icons.table_chart_outlined,
        contains: const [
          'Headed by weeks, class dates, or both',
          'PDF, Word or Excel (CSV), with totals and rate',
          'Signature lines for the professor, chair and dean',
        ],
        child: action(
          'Download class record',
          Icons.download_outlined,
          _downloadClassRecord,
        ),
      ),
      const SizedBox(height: 10),
      DocumentCard(
        title: 'Monthly monitoring form',
        description: 'The campus attendance monitoring form for one month.',
        icon: Icons.assignment_outlined,
        contains: const [
          'One row for each class held',
          'Paste each online class’s platform and meeting link',
          'PDF form to sign, or an Excel (CSV) list',
        ],
        child: action(
          'Open monthly form',
          Icons.open_in_new,
          () => context.push('/faculty/sections/$id/monitoring-form'),
          key: const ValueKey<String>('section-monitoring-form'),
        ),
      ),
      const SizedBox(height: 10),
      DocumentCard(
        title: 'Class photos and meeting proof',
        description: 'Proof that the classes you choose met, in one PDF.',
        icon: Icons.photo_library_outlined,
        contains: const [
          'Choose the classes one by one',
          'Photos for face-to-face classes, screenshots for online ones',
        ],
        child: action(
          'Choose classes',
          Icons.checklist,
          () => context.push('/faculty/sections/$id/photos'),
          key: const ValueKey<String>('section-photo-sessions'),
        ),
      ),
      const SizedBox(height: 10),
      DocumentCard(
        title: 'Master list',
        description: 'The official list of students enrolled in this class.',
        icon: Icons.description_outlined,
        contains: const ['PDF, Word or Excel (CSV)'],
        child: action(
          'Download master list',
          Icons.download_outlined,
          _downloadMasterList,
        ),
      ),
      const SizedBox(height: 16),
      const PartHeading('Bring in attendance'),
      const SizedBox(height: 8),
      DocumentCard(
        title: 'Import attendance',
        description:
            'For students who could not scan: add marks from your own sheet.',
        icon: Icons.fact_check,
        contains: const ['You check every mark before anything is saved'],
        child: action(
          'Import attendance',
          Icons.upload_file,
          () async {
            await context.push('/faculty/sections/$id/import-attendance');
            // Imports and undos change classes and rates.
            if (mounted) await _load();
          },
          key: const ValueKey<String>('section-import-attendance'),
        ),
      ),
    ];
  }
}

class _EnrollmentCodeRow extends StatelessWidget {
  const _EnrollmentCodeRow({
    required this.code,
    required this.expiry,
    required this.onCopy,
    required this.onShare,
    required this.onFullscreen,
    required this.onReset,
    required this.onDisable,
  });

  final String? code;
  final String? expiry;
  final VoidCallback onCopy;
  final VoidCallback onShare;
  final VoidCallback onFullscreen;
  final VoidCallback onReset;
  final VoidCallback onDisable;

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final active = code != null && code!.isNotEmpty;
    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: tokens.campus,
        border: Border.all(color: tokens.borderSubtle),
      ),
      child: Row(
        children: [
          Icon(
            Icons.key_outlined,
            size: 18,
            color: active ? tokens.maroon : tokens.muted,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  active ? code! : 'Enrollment code disabled',
                  style: Theme.of(context).textTheme.titleSmall?.copyWith(
                    fontWeight: FontWeight.w700,
                    letterSpacing: active ? 2 : 0,
                    fontFamily: 'monospace',
                  ),
                ),
                if (active && expiry != null && expiry!.isNotEmpty)
                  Text(
                    'Expires ${formatDateTimeLabel(expiry)}',
                    style: Theme.of(
                      context,
                    ).textTheme.bodySmall?.copyWith(color: tokens.muted),
                  ),
              ],
            ),
          ),
          IconButton(
            tooltip: 'Copy enrollment code',
            onPressed: active ? onCopy : null,
            icon: const Icon(Icons.copy_all_outlined, size: 18),
          ),
          IconButton(
            tooltip: 'Share enrollment code',
            onPressed: active ? onShare : null,
            icon: const Icon(Icons.share_outlined, size: 18),
          ),
          IconButton(
            tooltip: 'Show the code full screen',
            onPressed: active ? onFullscreen : null,
            icon: const Icon(Icons.fullscreen, size: 20),
          ),
          IconButton(
            tooltip: 'Reset enrollment code',
            onPressed: onReset,
            icon: const Icon(Icons.refresh, size: 18),
          ),
          IconButton(
            tooltip: 'Disable enrollment code',
            onPressed: active ? onDisable : null,
            icon: const Icon(Icons.block, size: 18),
          ),
        ],
      ),
    );
  }
}

/// Finds a student to add, searching the server as the professor types: nothing below two characters, one
/// request once typing pauses, and an older answer never replaces a newer one.
@visibleForTesting
class EnrollStudentSheet extends StatefulWidget {
  const EnrollStudentSheet({super.key, required this.search});

  final Future<EnrollCandidatePage> Function(String query) search;

  @override
  State<EnrollStudentSheet> createState() => _EnrollStudentSheetState();
}

class _EnrollStudentSheetState extends State<EnrollStudentSheet> {
  final TextEditingController _search = TextEditingController();
  Timer? _typing;
  int _asked = 0;
  bool _searching = false;
  String? _error;
  EnrollCandidatePage? _page;

  @override
  void dispose() {
    _typing?.cancel();
    _search.dispose();
    super.dispose();
  }

  void _onChanged(String text) {
    _typing?.cancel();
    final query = text.trim();
    final ticket = ++_asked;
    if (query.length < enrollSearchMinLength) {
      setState(() {
        _searching = false;
        _error = null;
        _page = null;
      });
      return;
    }
    setState(() => _searching = true);
    _typing = Timer(const Duration(milliseconds: 300), () async {
      try {
        final page = await widget.search(query);
        if (!mounted || ticket != _asked) return;
        setState(() {
          _page = page;
          _error = null;
          _searching = false;
        });
      } on Object catch (error) {
        if (!mounted || ticket != _asked) return;
        setState(() {
          _error = error is ApiRequestError
              ? error.message
              : 'Students could not be searched.';
          _searching = false;
        });
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final tokens = BrandTheme.of(context);
    final muted = Theme.of(
      context,
    ).textTheme.bodySmall?.copyWith(color: tokens.muted);
    final query = _search.text.trim();
    final rows = _page?.students ?? const <EnrollCandidate>[];
    final String? message =
        _error ??
        (query.length < enrollSearchMinLength
            ? 'Type at least 2 letters of a name, a student number or a school email.'
            : rows.isEmpty
            ? (_searching || _page == null
                  ? 'Searching…'
                  : 'No matching students. Students already in this section are not listed.')
            : null);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SizedBox(
        height: MediaQuery.sizeOf(context).height * 0.7,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    'Enroll a student',
                    style: Theme.of(context).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  const SizedBox(height: 8),
                  CampusTextField(
                    key: const ValueKey<String>('enroll-search'),
                    controller: _search,
                    hint: 'Name, student number or school email',
                    prefixIcon: Icons.search,
                    onChanged: _onChanged,
                  ),
                  if (_searching && rows.isNotEmpty)
                    const Padding(
                      padding: EdgeInsets.only(top: 8),
                      child: LinearProgressIndicator(minHeight: 2),
                    ),
                ],
              ),
            ),
            Expanded(
              child: message != null
                  ? Center(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 24),
                        child: Text(
                          message,
                          textAlign: TextAlign.center,
                          style: _error != null
                              ? muted?.copyWith(
                                  color: Theme.of(context).colorScheme.error,
                                )
                              : muted,
                        ),
                      ),
                    )
                  : ListView.separated(
                      itemCount: rows.length + (_page?.more == true ? 1 : 0),
                      separatorBuilder: (context, index) =>
                          Divider(height: 1, color: tokens.borderSubtle),
                      itemBuilder: (context, index) {
                        if (index >= rows.length) {
                          return Padding(
                            padding: const EdgeInsets.all(16),
                            child: Text(
                              'More students match. Type more of the name or the number.',
                              textAlign: TextAlign.center,
                              style: muted,
                            ),
                          );
                        }
                        final student = rows[index];
                        final details = <String>[
                          student.studentId,
                          if (student.program != null &&
                              student.program!.isNotEmpty)
                            student.program!,
                          if (student.yearLevel != null)
                            'Year ${student.yearLevel}',
                        ].where((part) => part.isNotEmpty).join(' · ');
                        return ListTile(
                          title: Text(student.fullName),
                          subtitle: Text(details),
                          trailing: const Icon(Icons.add, size: 18),
                          onTap: () => Navigator.of(context).pop(student),
                        );
                      },
                    ),
            ),
          ],
        ),
      ),
    );
  }
}

class _RoleAssignmentForm extends StatefulWidget {
  const _RoleAssignmentForm({required this.roles, required this.students});

  final List<SectionRole> roles;
  final List<User> students;

  @override
  State<_RoleAssignmentForm> createState() => _RoleAssignmentFormState();
}

class _RoleAssignmentFormState extends State<_RoleAssignmentForm> {
  SectionRoleType _role = SectionRoleType.president;
  String? _studentId;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        FacultyDropdown<SectionRoleType>(
          label: 'Role',
          hint: 'Choose role',
          value: _role,
          items: const [
            DropdownMenuItem<SectionRoleType>(
              value: SectionRoleType.president,
              child: Text('President'),
            ),
            DropdownMenuItem<SectionRoleType>(
              value: SectionRoleType.qac,
              child: Text('QAC — Quality Assurance Coordinator'),
            ),
          ],
          onChanged: (value) {
            if (value == null) return;
            setState(() => _role = value);
          },
        ),
        const SizedBox(height: 12),
        FacultyDropdown<String>(
          label: 'Student',
          hint: 'Choose a student',
          value: _studentId,
          items: [
            for (final student in widget.students)
              DropdownMenuItem<String>(
                value: student.id,
                child: Text(
                  '${student.fullName} (${student.studentId ?? '—'})',
                  overflow: TextOverflow.ellipsis,
                ),
              ),
          ],
          onChanged: (value) => setState(() => _studentId = value),
        ),
        const SizedBox(height: 12),
        Text(
          'One student may hold both roles when the section is small.',
          style: Theme.of(
            context,
          ).textTheme.bodySmall?.copyWith(color: BrandTheme.of(context).muted),
        ),
        const SizedBox(height: 16),
        CampusButton(
          label: 'Assign role',
          onPressed: _studentId == null
              ? null
              : () {
                  final student = widget.students.firstWhere(
                    (candidate) => candidate.id == _studentId,
                  );
                  Navigator.of(context).pop((role: _role, student: student));
                },
        ),
      ],
    );
  }
}

/// The message sent with a shared enrollment code. Mirrors
/// `enrollmentShareText` in `frontend/src/lib/share-enrollment.ts`.
String enrollmentShareText({
  required String? subjectName,
  required String sectionLabel,
  required String code,
  String? expiry,
}) {
  final until = expiry == null ? null : DateTime.tryParse(expiry);
  final lines = <String>[
    'Join ${subjectName == null || subjectName.isEmpty ? 'our class' : subjectName} ($sectionLabel) in PolyCheck.',
    'Open PolyCheck, tap Enroll, and type this code: $code',
    if (until != null) 'The code works until ${formatDisplayDate(expiry)}.',
  ];
  return lines.join('\n');
}

/// The enrollment code filling the screen, with how to use it.
class EnrollmentCodeFullscreen extends StatelessWidget {
  const EnrollmentCodeFullscreen({
    super.key,
    required this.code,
    required this.sectionLabel,
    required this.onCopy,
    required this.onShare,
    this.subjectName,
    this.expiry,
  });

  final String code;
  final String? subjectName;
  final String sectionLabel;
  final String? expiry;
  final VoidCallback onCopy;
  final VoidCallback onShare;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: BrandColors.brandDeepMaroon,
      appBar: AppBar(
        backgroundColor: BrandColors.brandDeepMaroon,
        foregroundColor: Colors.white,
        title: const Text('Enrollment code'),
        leading: IconButton(
          tooltip: 'Close',
          icon: const Icon(Icons.close),
          onPressed: () => Navigator.of(context).pop(),
        ),
      ),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisAlignment: MainAxisAlignment.center,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                subjectName == null || subjectName!.isEmpty
                    ? 'Join this class'
                    : subjectName!,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  color: Colors.white,
                  fontSize: 24,
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                sectionLabel,
                textAlign: TextAlign.center,
                style: const TextStyle(color: Colors.white70, fontSize: 16),
              ),
              const SizedBox(height: 28),
              FittedBox(
                fit: BoxFit.scaleDown,
                child: SelectableText(
                  code,
                  style: const TextStyle(
                    color: BrandColors.brandGold,
                    fontFamily: 'monospace',
                    fontSize: 72,
                    fontWeight: FontWeight.w900,
                    letterSpacing: 6,
                  ),
                ),
              ),
              const SizedBox(height: 28),
              const Text(
                'Open PolyCheck, tap Enroll, and type this code.',
                textAlign: TextAlign.center,
                style: TextStyle(color: Colors.white, fontSize: 18),
              ),
              if (expiry != null) ...[
                const SizedBox(height: 8),
                Text(
                  'Works until ${formatDisplayDate(expiry)}',
                  textAlign: TextAlign.center,
                  style: const TextStyle(color: Colors.white70),
                ),
              ],
              const SizedBox(height: 28),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: onCopy,
                      icon: const Icon(Icons.copy_all_outlined, size: 18),
                      label: const Text('Copy'),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: Colors.white,
                        side: const BorderSide(color: Colors.white38),
                        minimumSize: const Size(0, 48),
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: ElevatedButton.icon(
                      onPressed: onShare,
                      icon: const Icon(Icons.share_outlined, size: 18),
                      label: const Text('Share'),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: BrandColors.brandGold,
                        foregroundColor: BrandColors.brandDeepMaroon,
                        minimumSize: const Size(0, 48),
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
