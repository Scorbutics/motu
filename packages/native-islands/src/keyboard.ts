// @motujs/native-islands — What a lift on the live screen does with the page's own keyboard.

/** A rectangle on the page, as `getBoundingClientRect` gives it. */
type Box = { left: number; top: number; right: number; bottom: number };

/** How far a finger may travel (CSS px) and still have tapped: Android's own touch slop is 8 dp. */
const SLOP = 10;

/**
 * The app wants a keyboard for as long as one of its text fields has the focus, and tapping elsewhere does not
 * take that focus away (nor does it on a device). A mouse has a real keyboard beside it: it keeps the
 * page's input focused, so the next key is typed. A FINGER brings up the phone's keyboard by doing that, so
 * only a tap on a text field does; a tap elsewhere puts the keyboard away, and a scroll leaves it as it is.
 * With no text field known (a field its renderer does not describe), any lift keeps it: better up than unreachable.
 */
export function keyboardAfterLift(
  pointer: string, down: { x: number; y: number } | undefined, up: { x: number; y: number }, fields: readonly Box[],
): 'show' | 'hide' | 'leave' {
  if (pointer !== 'touch' || !fields.length) return 'show';
  if (!down || Math.hypot(up.x - down.x, up.y - down.y) > SLOP) return 'leave';
  return fields.some((b) => up.x >= b.left && up.x < b.right && up.y >= b.top && up.y < b.bottom) ? 'show' : 'hide';
}
