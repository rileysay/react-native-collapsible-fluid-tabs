#import "CFTHeaderPagingGate.h"

#import <UIKit/UIGestureRecognizerSubclass.h>

@implementation CFTHeaderPagingGate

- (BOOL)canPreventGestureRecognizer:(UIGestureRecognizer *)other
{
  return other == self.blockedPan || other == self.blockedHandler;
}

@end
