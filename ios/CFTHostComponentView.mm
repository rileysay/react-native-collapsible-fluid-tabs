#import "CFTHostComponentView.h"

#import "CFTScrollCoordinator.h"

#import <react/renderer/components/CollapsibleFluidTabsSpec/ComponentDescriptors.h>
#import <react/renderer/components/CollapsibleFluidTabsSpec/Props.h>

using namespace facebook::react;

@implementation CFTHostComponentView {
  // The coordinator adds recognizers to this view as it is made, and takes
  // them off as this view goes. Only in between is it told of changes to them.
  BOOL _coordinatorReady;
  NSInteger _activePageIndex;
  BOOL _paging;
}

+ (ComponentDescriptorProvider)componentDescriptorProvider
{
  return concreteComponentDescriptorProvider<CollapsibleFluidTabsHostComponentDescriptor>();
}

// It holds a list's pan and its pages' registrations, so it is never reused
// for another container.
+ (BOOL)shouldBeRecycled
{
  return NO;
}

- (instancetype)initWithFrame:(CGRect)frame
{
  if (self = [super initWithFrame:frame]) {
    static const auto defaultProps = std::make_shared<const CollapsibleFluidTabsHostProps>();
    _props = defaultProps;
    _coordinator = [[CFTScrollCoordinator alloc] initWithHost:self];
    _coordinatorReady = YES;
  }
  return self;
}

- (void)dealloc
{
  _coordinatorReady = NO;
  // Weak references to this view already read nil, so the coordinator is
  // handed it to give the pan back to a list that lives on.
  [_coordinator tearDownWithHost:self];
}

- (void)updateProps:(const Props::Shared &)props oldProps:(const Props::Shared &)oldProps
{
  const auto &newProps = *std::static_pointer_cast<const CollapsibleFluidTabsHostProps>(props);
  _activePageIndex = MAX(0, (NSInteger)newProps.activePageIndex);
  _paging = newProps.paging;
  [super updateProps:props oldProps:oldProps];
}

- (void)finalizeUpdates:(RNComponentViewUpdateMask)updateMask
{
  [super finalizeUpdates:updateMask];
  // The page index and paging can change in one transaction: apply them
  // together, once.
  if (updateMask & RNComponentViewUpdateMaskProps) [self applyProps];
}

- (void)applyProps
{
  [_coordinator updateActivePageIndex:_activePageIndex paging:_paging];
}

- (void)didMoveToWindow
{
  [super didMoveToWindow];
  [_coordinator setAttached:self.window != nil];
  [self applyProps];
}

- (void)layoutSubviews
{
  [super layoutSubviews];
  [_coordinator reconcile];
}

// Gesture Handler binding or unbinding the Native gesture on this view adds or
// removes its recognizer here, and gives no other notice.
- (void)addGestureRecognizer:(UIGestureRecognizer *)gestureRecognizer
{
  [super addGestureRecognizer:gestureRecognizer];
  if (_coordinatorReady) [_coordinator hostRecognizersChanged];
}

- (void)removeGestureRecognizer:(UIGestureRecognizer *)gestureRecognizer
{
  [super removeGestureRecognizer:gestureRecognizer];
  if (_coordinatorReady) [_coordinator hostRecognizersChanged];
}

@end
