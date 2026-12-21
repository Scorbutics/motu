import { nativeElement } from '@motujs/native-islands';

// TimingCurves' CurvePlot(preset: TimingPreset, time: Double, position: Double), unchanged: the curve,
// its grid and a marker at (time, position). ../upstream/Samples/TimingCurves/Sources/CurvePlot.swift.
// `preset` is given by its raw value ("Linear", "Ease In", "Ease Out", "Ease In-Out").
export const element = nativeElement({
  tag: 'x-curve-plot',
  platform: 'ios',
  target: 'TimingCurves.CurvePlot',
  contract: {
    input: [
      // Where the app's TimingCurveView starts: Ease Out, at the start of the motion.
      { name: 'preset', default: 'Ease Out' },
      { name: 'time', default: 0 },
      { name: 'position', default: 0 },
    ],
    output: {},
  },
});
