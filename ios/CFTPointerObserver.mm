#import "CFTPointerObserver.h"

#import <UIKit/UIGestureRecognizerSubclass.h>

@implementation CFTPointerObserver {
  NSMutableSet<UITouch *> *_tracked;
}

- (instancetype)initWithTarget:(id)target action:(SEL)action
{
  if ((self = [super initWithTarget:target action:action])) {
    _tracked = [NSMutableSet new];
    self.cancelsTouchesInView = NO;
    self.delaysTouchesBegan = NO;
    self.delaysTouchesEnded = NO;
  }
  return self;
}

// Only fingers still down are counted, by asking each touch itself. This
// recognizer can be failed while a finger is down (Gesture Handler does so
// when a pager takes the touch), and it hears no more of that touch after.
- (void)forgetLiftedTouches
{
  NSMutableSet<UITouch *> *lifted = nil;
  for (UITouch *touch in _tracked) {
    if (touch.phase != UITouchPhaseEnded && touch.phase != UITouchPhaseCancelled) continue;
    if (!lifted) lifted = [NSMutableSet new];
    [lifted addObject:touch];
  }
  if (lifted) [_tracked minusSet:lifted];
}

- (NSUInteger)pointerCount
{
  [self forgetLiftedTouches];
  return _tracked.count;
}

- (void)forgetAllTouches
{
  [_tracked removeAllObjects];
}

- (BOOL)canPreventGestureRecognizer:(UIGestureRecognizer *)other
{
  return NO;
}

- (BOOL)canBePreventedByGestureRecognizer:(UIGestureRecognizer *)other
{
  return NO;
}

- (void)touchesBegan:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event
{
  [_tracked unionSet:touches];
  if (self.pointerCountChanged) self.pointerCountChanged(_tracked.count);
}

- (void)touchesMoved:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event
{
}

- (void)touchesEnded:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event
{
  [_tracked minusSet:touches];
  NSUInteger count = self.pointerCount;
  if (self.pointerCountChanged) self.pointerCountChanged(count);
  if (count == 0) self.state = UIGestureRecognizerStateFailed;
}

- (void)touchesCancelled:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event
{
  [self touchesEnded:touches withEvent:event];
}

- (void)reset
{
  [super reset];
  // A finger that is still down stays counted: see forgetLiftedTouches.
  NSUInteger count = self.pointerCount;
  if (self.pointerCountChanged) self.pointerCountChanged(count);
}

@end
