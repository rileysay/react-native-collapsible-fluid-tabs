#import "CFTOverlayTapGate.h"

#import <UIKit/UIGestureRecognizerSubclass.h>
#import <math.h>

// The default swipeFailDistance: the travel at which the pager turns a
// vertical touch down and leaves it to the list. So a drag from the control is
// held back no longer than it already is, since the pager sees every touch on
// the host and the list's pan already waits for it.
static const CGFloat CFTOverlayTapSlop = 10;

@implementation CFTOverlayTapGate {
  __weak UITouch *_touch;
  CGPoint _start;
}

- (instancetype)initWithTarget:(id)target action:(SEL)action
{
  if ((self = [super initWithTarget:target action:action])) {
    self.cancelsTouchesInView = NO;
    self.delaysTouchesBegan = NO;
    self.delaysTouchesEnded = NO;
  }
  return self;
}

- (BOOL)canPreventGestureRecognizer:(UIGestureRecognizer *)other
{
  return other == self.blockedPan || other == self.blockedHandler;
}

- (BOOL)canBePreventedByGestureRecognizer:(UIGestureRecognizer *)other
{
  return NO;
}

- (BOOL)isNear:(UITouch *)touch
{
  CGPoint now = [touch locationInView:nil];
  return hypot(now.x - _start.x, now.y - _start.y) < CFTOverlayTapSlop;
}

- (void)touchesBegan:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event
{
  [super touchesBegan:touches withEvent:event];
  UITouch *touch = touches.anyObject;
  // One finger on this host is a tap. Another one here, already down or
  // coming down now, gives the list back. A finger elsewhere, such as a thumb
  // on a bottom bar, is not this host's to judge.
  BOOL otherFingerHere = NO;
  for (UITouch *other in event.allTouches) {
    if (other != touch && other.phase != UITouchPhaseEnded && other.phase != UITouchPhaseCancelled &&
        [other.view isDescendantOfView:self.view]) {
      otherFingerHere = YES;
      break;
    }
  }
  if (_touch || touches.count != 1 || otherFingerHere) {
    self.state = UIGestureRecognizerStateFailed;
    return;
  }
  _touch = touch;
  _start = [touch locationInView:nil];
}

- (void)touchesMoved:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event
{
  [super touchesMoved:touches withEvent:event];
  UITouch *touch = _touch;
  if (!touch || ![touches containsObject:touch]) return;
  // Window coordinates: the page may move under a still finger.
  if (![self isNear:touch]) self.state = UIGestureRecognizerStateFailed;
}

- (void)touchesEnded:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event
{
  [super touchesEnded:touches withEvent:event];
  if (self.state != UIGestureRecognizerStatePossible) return;
  UITouch *touch = _touch;
  // Where the finger lifts counts too: a quick short flick can lift far from
  // where it came down with no move reported in between.
  self.state = touch && [touches containsObject:touch] && [self isNear:touch] ? UIGestureRecognizerStateRecognized
                                                                              : UIGestureRecognizerStateFailed;
}

- (void)touchesCancelled:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event
{
  [super touchesCancelled:touches withEvent:event];
  self.state = UIGestureRecognizerStateFailed;
}

- (void)reset
{
  [super reset];
  _touch = nil;
}

@end
