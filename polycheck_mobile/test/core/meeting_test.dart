import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/utils/meeting.dart';

/// Parity with `shared/src/utils/meeting.ts`.
void main() {
  test('names the platform of a known meeting link', () {
    const links = <String, String>{
      'https://teams.microsoft.com/l/meetup-join/x': 'Microsoft Teams',
      'https://meet.google.com/abc-defg-hij': 'Google Meet',
      'https://us05web.zoom.us/j/123': 'Zoom',
      'https://school.webex.com/meet/a': 'Webex',
      'https://m.me/j/abc': 'Messenger',
    };
    for (final entry in links.entries) {
      expect(platformFromLink(entry.key), entry.value, reason: entry.key);
    }
  });

  test('does not name a look-alike or an unknown address', () {
    for (final link in <String>[
      'https://evilzoom.us/j/1',
      'https://meet.google.com.example.org/a',
      'https://example.org/meet',
      'zoom.us/j/1',
      '',
    ]) {
      expect(platformFromLink(link), isNull, reason: link);
    }
  });

  // 10:00 in Manila on 2099-03-02.
  final now = DateTime.utc(2099, 3, 2, 2);

  String? join({
    bool online = true,
    String? link = 'https://zoom.us/j/1',
    String date = '2099-03-02',
    String endTime = '12:00',
    bool isActive = false,
  }) => joinableMeetingLink(
    online: online,
    meetingLink: link,
    date: date,
    endTime: endTime,
    isActive: isActive,
    now: now,
  );

  test('a class can be joined until its time is over', () {
    expect(join(), isNotNull);
    expect(join(date: '2099-03-09'), isNotNull);
    expect(join(endTime: '10:00'), isNull);
    expect(join(date: '2099-03-01'), isNull);
    // A class still running stays joinable past its scheduled end.
    expect(join(endTime: '09:00', isActive: true), isNotNull);
  });

  test('only an online class with a web link can be joined', () {
    expect(join(online: false), isNull);
    expect(join(link: null), isNull);
    expect(join(link: 'javascript:alert(1)'), isNull);
  });

  test('uses the campus calendar, not the phone’s', () {
    // 00:30 in Manila on 3 March is still 2 March in UTC.
    final campus = campusDateAndTime(DateTime.utc(2099, 3, 2, 16, 30));
    expect(campus, (date: '2099-03-03', time: '00:30'));
  });
}
