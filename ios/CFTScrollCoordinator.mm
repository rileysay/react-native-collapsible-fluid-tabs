#import "CFTScrollCoordinator.h"

#import "CFTHeaderPagingGate.h"
#import "CFTOverlayTapGate.h"
#import "CFTPageRegistration.h"
#import "CFTPointerObserver.h"

#import <React/RCTScrollViewComponentView.h>
#import <React/RCTViewComponentView.h>
#import <RNGestureHandler/RNGestureHandler.h>
#import <RNGestureHandler/RNNativeViewHandler.h>
#import <math.h>

// How a drag on the header scrolls the active list.
//
// A UIScrollView's panGestureRecognizer can be added to an ancestor view and
// still drive its scroll view, with UIKit's own scrolling, flings and bounce.
// Apple engineers demonstrated this UIKit technique at WWDC (2012 session 223
// and 2014 session 235). The host wraps the header and the pager, so with the
// active list's pan moved onto it, a drag that starts on the header, or on a
// button in it, scrolls that list.
//
// Gesture Handler does not own that pan. For a recognizer it does not own, its
// findGestureHandlerByRecognizer gives the Native gesture found on that
// recognizer's view. The library wraps the host in a GestureDetector with one
// Native gesture, configured like the lists' own, and that gesture supplies
// the moved pan's relations: the pan waits for the pager's pans, and presses
// are cancelled when a drag becomes a scroll. So a pan is only hosted while
// such a Native gesture is bound to the host, and is given back if it goes.
//
// The pan goes back onto its list when the tab changes, the list unmounts, the
// host leaves the window or the app resigns active, and off the host if its
// list has gone.

// The Page marks the boundary around one list's scroll component. Stop at the
// first scroll view on each branch, so a carousel inside the list is not
// counted.
static void CFTCollectOuterScrollViews(UIView *view, NSMutableSet<UIScrollView *> *result)
{
  if ([view isKindOfClass:RCTScrollViewComponentView.class]) {
    [result addObject:((RCTScrollViewComponentView *)view).scrollView];
    return;
  }
  if ([view isKindOfClass:UIScrollView.class]) {
    [result addObject:(UIScrollView *)view];
    return;
  }
  for (UIView *child in view.subviews) CFTCollectOuterScrollViews(child, result);
}

static BOOL CFTRecognizerHasActiveDrag(UIGestureRecognizer *_Nullable recognizer)
{
  return recognizer.state == UIGestureRecognizerStateBegan || recognizer.state == UIGestureRecognizerStateChanged;
}

@interface CFTScrollCoordinator () <UIGestureRecognizerDelegate>
@end

@implementation CFTScrollCoordinator {
  __weak UIView *_host;
  NSMutableDictionary<NSNumber *, CFTPageRegistration *> *_pages;
  CFTPointerObserver *_pointers;
  CFTHeaderPagingGate *_pagingGate;
  CFTOverlayTapGate *_overlayGate;
  // The list whose pan is on the host, and the registered Page holding it, for
  // telling its list from what is laid over it.
  __weak UIScrollView *_owner;
  __weak UIView *_ownerPage;
  __weak RNGestureHandler *_ownerHandler;
  // The pan moved onto the host, kept so it can be given back, or taken off
  // the host, even when its list has gone.
  __weak UIPanGestureRecognizer *_hostedPan;
  NSInteger _requestedIndex;
  NSInteger _committedIndex;
  BOOL _paging;
  BOOL _attached;
  BOOL _backgrounded;
  BOOL _reconcileScheduled;
  BOOL _reconciling;
  // Set as this goes away. Taking the recognizers off the host can call back
  // in here, and nothing may be scheduled on an object that is going.
  BOOL _tearingDown;
#if DEBUG
  BOOL _waitingForHandler;
#endif
}

- (instancetype)initWithHost:(UIView *)host
{
  if ((self = [super init])) {
    _host = host;
    _pages = [NSMutableDictionary new];
    _requestedIndex = 0;
    _committedIndex = NSNotFound;
    _pointers = [[CFTPointerObserver alloc] initWithTarget:nil action:NULL];
    __weak CFTScrollCoordinator *weakSelf = self;
    _pointers.pointerCountChanged = ^(NSUInteger count) {
      if (count == 0) [weakSelf scheduleReconcileAfterTouchDelivery];
    };
    [host addGestureRecognizer:_pointers];
    _pagingGate = [[CFTHeaderPagingGate alloc] initWithTarget:nil action:NULL];
    _pagingGate.delegate = self;
    _pagingGate.cancelsTouchesInView = NO;
    [host addGestureRecognizer:_pagingGate];
    _overlayGate = [[CFTOverlayTapGate alloc] initWithTarget:self action:@selector(overlayTapRecognized:)];
    _overlayGate.delegate = self;
    [host addGestureRecognizer:_overlayGate];
    NSNotificationCenter *center = NSNotificationCenter.defaultCenter;
    [center addObserver:self
               selector:@selector(willResignActive:)
                   name:UIApplicationWillResignActiveNotification
                 object:nil];
    [center addObserver:self
               selector:@selector(didBecomeActive:)
                   name:UIApplicationDidBecomeActiveNotification
                 object:nil];
  }
  return self;
}

- (void)dealloc
{
  // The host does this as it goes. This covers this being let go otherwise.
  [self tearDownWithHost:_host];
}

- (void)tearDownWithHost:(UIView *)host
{
  if (_tearingDown) return;
  _tearingDown = YES;
  [NSNotificationCenter.defaultCenter removeObserver:self];
  // Fabric reuses scroll views, so a list must never be left without its pan.
  [self restoreHostedPan:YES host:host];
  [self forgetOwner];
  [_pages removeAllObjects];
  _pointers.pointerCountChanged = nil;
  [host removeGestureRecognizer:_pointers];
  _pagingGate.delegate = nil;
  [host removeGestureRecognizer:_pagingGate];
  // The only recognizer here with this coordinator as its target. UIKit may
  // hold the gate past this point, in the middle of a touch, and must not
  // then message a coordinator that has gone.
  [_overlayGate removeTarget:self action:NULL];
  _overlayGate.delegate = nil;
  [host removeGestureRecognizer:_overlayGate];
}

- (void)updateActivePageIndex:(NSInteger)index paging:(BOOL)paging
{
  NSAssert(NSThread.isMainThread, @"Header scroll props must commit on the main thread");
  _requestedIndex = MAX(0, index);
  _paging = paging;
  [self reconcile];
}

- (void)setAttached:(BOOL)attached
{
  _attached = attached;
  if (attached) {
    [self reconcile];
    return;
  }
  [self restoreOwner:YES];
  [self resetRecognizers];
}

// Fails each of this coordinator's recognizers, and forgets every finger: no
// end will be heard of the touches under way.
- (void)resetRecognizers
{
  _pointers.enabled = NO;
  _pointers.enabled = YES;
  [_pointers forgetAllTouches];
  _pagingGate.enabled = NO;
  _pagingGate.enabled = YES;
  _overlayGate.enabled = NO;
  _overlayGate.enabled = YES;
}

- (void)registerPage:(UIView *)page index:(NSInteger)index
{
  UIView *host = _host;
  if (_tearingDown || !host || ![page isDescendantOfView:host]) return;
  NSMutableSet<UIScrollView *> *candidates = [NSMutableSet new];
  for (UIView *child in page.subviews) CFTCollectOuterScrollViews(child, candidates);
  if (candidates.count != 1) {
    // None while the list is mounting. With more than one, no list is chosen
    // by its accidental position in the view tree.
#if DEBUG
    if (candidates.count > 1) {
      NSLog(
          @"[CollapsibleFluidTabs] Page %ld holds more than one outer scroll view, so header drags do not scroll it",
          (long)index);
    }
#endif
    [self unregisterPage:page];
    return;
  }
  UIScrollView *scrollView = candidates.anyObject;
  CFTPageRegistration *existing = _pages[@(index)];
  if (existing.page == page && existing.scrollView == scrollView) {
    [self reconcile];
    return;
  }
  [self unregisterPage:page];
  if (existing.page && existing.page != page) {
#if DEBUG
    NSLog(@"[CollapsibleFluidTabs] Two pages have index %ld; the later one is ignored", (long)index);
#endif
    return;
  }
  CFTPageRegistration *registration = [CFTPageRegistration new];
  registration.page = page;
  registration.scrollView = scrollView;
  _pages[@(index)] = registration;
  [self reconcile];
}

- (void)unregisterPage:(UIView *)page
{
  for (NSNumber *key in _pages.allKeys) {
    CFTPageRegistration *registration = _pages[key];
    if (registration.page == page || !registration.page || !registration.scrollView) {
      if (registration.scrollView == _owner) [self restoreOwner:YES];
      [_pages removeObjectForKey:key];
    }
  }
}

- (void)hostRecognizersChanged
{
  [self scheduleReconcileAfterTouchDelivery];
}

// The first Gesture Handler Native gesture bound to the host. The hosted pan
// answers to it.
- (nullable RNGestureHandler *)handlerOnHost
{
  for (UIGestureRecognizer *recognizer in _host.gestureRecognizers) {
    RNGestureHandler *handler = recognizer.gestureHandler;
    if ([handler isKindOfClass:RNNativeViewGestureHandler.class]) return handler;
  }
  return nil;
}

- (BOOL)ownerIsHosted
{
  // The list still in its page, its own pan still on the host, and the Native
  // gesture it answers to still bound there.
  UIView *host = _host;
  UIScrollView *owner = _owner;
  UIPanGestureRecognizer *pan = _hostedPan;
  RNGestureHandler *onHost = [self handlerOnHost];
  return host != nil && owner != nil && pan != nil && pan == owner.panGestureRecognizer && pan.view == host &&
      onHost != nil && onHost == _ownerHandler && [owner isDescendantOfView:_ownerPage];
}

// Puts the hosted pan back on its list, or takes it off the host if the list
// has gone. The host is passed in, since during its dealloc a weak reference
// to it reads nil.
- (void)restoreHostedPan:(BOOL)cancelTouches host:(nullable UIView *)host
{
  UIPanGestureRecognizer *pan = _hostedPan;
  _hostedPan = nil;
  if (!pan) return;
  UIView *panView = pan.view;
  // Moved on by something else already: it is no longer this host's to give
  // back.
  if (panView && panView != host) return;
  UIScrollView *list = _owner;
  BOOL enabled = pan.enabled;
  if (cancelTouches) pan.enabled = NO;
  // With no view read, as can happen while the host is in its dealloc, the
  // pan is taken off the host by name rather than left there.
  if (list) {
    if (!panView) [host removeGestureRecognizer:pan];
    [list addGestureRecognizer:pan];
  } else {
    [(panView ?: host) removeGestureRecognizer:pan];
  }
  if (cancelTouches) pan.enabled = enabled;
}

- (void)restoreOwner:(BOOL)cancelTouches
{
  [self restoreHostedPan:cancelTouches host:_host];
  [self forgetOwner];
}

- (void)forgetOwner
{
  _owner = nil;
  _ownerPage = nil;
  _ownerHandler = nil;
  _committedIndex = NSNotFound;
  _pagingGate.blockedPan = nil;
  _pagingGate.blockedHandler = nil;
  _overlayGate.blockedPan = nil;
  _overlayGate.blockedHandler = nil;
}

- (void)reconcile
{
  UIView *host = _host;
  if (_reconciling || _tearingDown || !_attached || _backgrounded || !host.window) return;
  if ((_owner || _hostedPan) && ![self ownerIsHosted]) {
    // Gesture Handler may have unbound or rebound the host's Native gesture
    // during a Fabric commit, or the list may have been unmounted.
    [self restoreOwner:NO];
  }
  if (_paging || _pointers.pointerCount != 0 || CFTRecognizerHasActiveDrag(_owner.panGestureRecognizer) ||
      CFTRecognizerHasActiveDrag(_ownerHandler.recognizer)) {
    return;
  }
  CFTPageRegistration *next = _pages[@(_requestedIndex)];
  UIView *nextPage = next.page;
  UIScrollView *nextList = next.scrollView;
  if (nextPage && nextList && ![nextList isDescendantOfView:nextPage]) {
    // Its list was unmounted below the page, which the page is not told of,
    // and Fabric may reuse that scroll view elsewhere. Look for the page's
    // list again; registering it reconciles.
    [self unregisterPage:nextPage];
    [self registerPage:nextPage index:_requestedIndex];
    return;
  }
  if (!nextList) {
    // A page with no list registered here, such as one whose lists belong to
    // a pager of its own inside it, with its own host. The previous page's
    // list gets its pan back rather than leave it, and the paging gate, on
    // this host, where they would still take part in every touch on the page
    // now showing. The pan is taken off even when its list has gone, or it
    // would stay on the host taking every touch there.
    if (_owner || _hostedPan) [self restoreOwner:NO];
    return;
  }
  if (!nextPage.window || ![nextPage isDescendantOfView:host]) return;
  if (nextList == _owner && _committedIndex == _requestedIndex) return;
  RNGestureHandler *handler = [self handlerOnHost];
#if DEBUG
  BOOL waiting = handler == nil;
  if (waiting && !_waitingForHandler) {
    NSLog(@"[CollapsibleFluidTabs] A page is registered, but no Native gesture is bound to the header host yet, so "
          @"header drags do not scroll its list");
  }
  _waitingForHandler = waiting;
#endif
  // Wait for the Native gesture rather than host a pan with no relations,
  // which would skip the pager's priority and press cancellation.
  if (!handler || CFTRecognizerHasActiveDrag(handler.recognizer) ||
      CFTRecognizerHasActiveDrag(nextList.panGestureRecognizer)) {
    return;
  }
  _reconciling = YES;
  [self restoreOwner:NO];
  UIPanGestureRecognizer *pan = nextList.panGestureRecognizer;
  // Only from its own list. Adding a recognizer to a view moves it there, and
  // that is all: Gesture Handler is told nothing.
  if (pan.view == nextList) {
    [host addGestureRecognizer:pan];
    _hostedPan = pan;
    _owner = nextList;
    _ownerPage = nextPage;
    _ownerHandler = handler;
    _committedIndex = _requestedIndex;
    _pagingGate.blockedPan = pan;
    _pagingGate.blockedHandler = handler.recognizer;
    _overlayGate.blockedPan = pan;
    _overlayGate.blockedHandler = handler.recognizer;
  }
  _reconciling = NO;
}

- (void)scheduleReconcileAfterTouchDelivery
{
  if (_reconcileScheduled || _tearingDown) return;
  _reconcileScheduled = YES;
  __weak CFTScrollCoordinator *weakSelf = self;
  // A touch-ended callback can run before UIKit updates the other
  // recognizers. Commit after the current event delivery; this is not a timer
  // or a retry loop.
  dispatch_async(dispatch_get_main_queue(), ^{
    CFTScrollCoordinator *coordinator = weakSelf;
    if (!coordinator) return;
    coordinator->_reconcileScheduled = NO;
    [coordinator reconcile];
  });
}

// A stationary tap on a floating control or the top tab bar should reach
// the control even while the list is gliding. The gate releases drags.
- (BOOL)isTapProtectedView:(UIView *)view
{
  UIView *host = _host;
  UIView *page = _ownerPage;
  if (!host || !view || !page || [view isDescendantOfView:page]) return NO;
  // The pager is the topmost React view between the page and the host, not
  // the host's topmost subview. React Native can hold a view's children in a
  // plain view of its own, as it does when the view's style clips them and
  // draws a shadow or an outline, and that view holds the header too.
  UIView *pager = nil;
  for (UIView *ancestor = page; ancestor != host; ancestor = ancestor.superview) {
    if (!ancestor) return NO;
    if ([ancestor isKindOfClass:RCTViewComponentView.class]) pager = ancestor;
  }
  // Floating controls are inside the pager but outside the list's Page.
  // The top bar is a sibling of the pager. Follow the actual hit view up
  // to its slot so animated and custom bars need no coordinate estimates.
  for (UIView *ancestor = view; ancestor && ancestor != host; ancestor = ancestor.superview) {
    if (ancestor == pager) return YES;
    if ([ancestor isKindOfClass:RCTViewComponentView.class] &&
        [((RCTViewComponentView *)ancestor).nativeId isEqualToString:@"CFTTopTabBar"]) {
      return YES;
    }
  }
  return NO;
}

// A tap on a control laid over the page has just landed. UIKit may have
// stopped the list's glide when the finger came down, and with its pan held
// back by the gate nothing then finishes a bounce that was under way. So once
// this touch is over, a list left at rest past its top or bottom is put back
// inside, the way it would have settled.
- (void)overlayTapRecognized:(CFTOverlayTapGate *)gate
{
  if (gate.state != UIGestureRecognizerStateRecognized) return;
  __weak UIScrollView *weakOwner = _owner;
  dispatch_async(dispatch_get_main_queue(), ^{
    UIScrollView *list = weakOwner;
    if (!list || list.isDragging || list.isDecelerating || list.isTracking || list.refreshControl.isRefreshing) return;
    UIEdgeInsets inset = list.adjustedContentInset;
    CGFloat top = -inset.top;
    CGFloat bottom = MAX(top, list.contentSize.height + inset.bottom - list.bounds.size.height);
    CGFloat y = list.contentOffset.y;
    if (y >= top - 0.5 && y <= bottom + 0.5) return;
    [list setContentOffset:CGPointMake(list.contentOffset.x, MIN(MAX(y, top), bottom)) animated:YES];
  });
}

#pragma mark - UIGestureRecognizerDelegate

- (BOOL)gestureRecognizer:(UIGestureRecognizer *)recognizer shouldReceiveTouch:(UITouch *)touch
{
  UIScrollView *owner = _owner;
  if (!owner) return NO;
  BOOL ownershipPending = _paging || _requestedIndex != _committedIndex;
  if (recognizer == _overlayGate) {
    // A later finger is seen too, so that the gate fails and gives the list
    // back.
    if (_overlayGate.numberOfTouches > 0) return YES;
    return !ownershipPending && [self isTapProtectedView:touch.view];
  }
  if (recognizer != _pagingGate) return NO;
  return ownershipPending && ![touch.view isDescendantOfView:owner];
}

- (BOOL)gestureRecognizerShouldBegin:(UIGestureRecognizer *)recognizer
{
  if (recognizer != _pagingGate) return YES;
  CGPoint velocity = [_pagingGate velocityInView:_host];
  return fabs(velocity.y) >= fabs(velocity.x);
}

- (BOOL)gestureRecognizer:(UIGestureRecognizer *)recognizer
    shouldBeRequiredToFailByGestureRecognizer:(UIGestureRecognizer *)other
{
  // Asked of the delegate each time, so the relation goes with this host. A
  // permanent requireGestureRecognizerToFail: would outlive the pan's return.
  if (recognizer == _overlayGate) {
    return other == _overlayGate.blockedPan || other == _overlayGate.blockedHandler;
  }
  return recognizer == _pagingGate && (other == _pagingGate.blockedPan || other == _pagingGate.blockedHandler);
}

#pragma mark - App state

- (void)willResignActive:(NSNotification *)notification
{
  _backgrounded = YES;
  [self restoreOwner:YES];
  [self resetRecognizers];
}

- (void)didBecomeActive:(NSNotification *)notification
{
  _backgrounded = NO;
  [self reconcile];
}

@end
