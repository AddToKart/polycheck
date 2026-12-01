import 'package:flutter_test/flutter_test.dart';
import 'package:polycheck_mobile/src/core/widgets/lively.dart';
import 'package:polycheck_mobile/src/core/widgets/now_card.dart';

SpotlightClass _class(
  String id,
  String start,
  String end,
  SpotlightState state,
) => SpotlightClass(
  id: id,
  title: id,
  detail: 'Sec A',
  startTime: start,
  endTime: end,
  state: state,
);

void main() {
  test('a running class wins and counts down its time', () {
    final spot = pickSpotlight([
      _class('next', '13:00', '14:00', SpotlightState.waiting),
      _class('now', '09:00', '10:00', SpotlightState.running),
    ], 9 * 60 + 15);
    expect(spot.item?.id, 'now');
    expect(spot.running, isTrue);
    expect(spot.note, '45 min left of class time');
    expect(spot.progress, 0.25);
  });

  test('a class that is still open after its time says so', () {
    final spot = pickSpotlight([
      _class('late', '09:00', '10:00', SpotlightState.running),
    ], 11 * 60);
    expect(spot.note, 'Class time is over and attendance is still open');
    expect(spot.progress, 1);
  });

  test('the next class skips ones whose time has passed', () {
    final spot = pickSpotlight([
      _class('missed', '07:00', '08:00', SpotlightState.waiting),
      _class('later', '13:30', '15:00', SpotlightState.waiting),
    ], 12 * 60);
    expect(spot.item?.id, 'later');
    expect(spot.note, 'Starts in 1 hr 30 min');
  });

  test('nothing is left once every class is over', () {
    final spot = pickSpotlight([
      _class('done', '07:00', '08:00', SpotlightState.done),
    ], 12 * 60);
    expect(spot.item, isNull);
  });

  test('campus time is eight hours ahead of UTC', () {
    expect(campusMinutesOf(DateTime.utc(2026, 12, 1, 1, 30)), 9 * 60 + 30);
  });

  test('initials skip titles and figures earn their own bar', () {
    expect(initialsOf('Prof. Juan Miguel Dela Cruz'), 'JM');
    expect(initialsOf('  '), '?');
    expect(meterOf('67%'), 67);
    expect(meterOf('1/4'), 25);
    expect(meterOf('0/0'), 0);
    expect(meterOf('12'), isNull);
  });
}
