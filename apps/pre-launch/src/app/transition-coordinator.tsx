'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';

type WelcomeRoute = '/welcome' | '/barev';
type TransitionRoute = WelcomeRoute | '/workspace/choose';
type TransitionDirection = 'forward' | 'reverse';

type ActiveNavigation = {
  destination: TransitionRoute;
  sourceImage: HTMLImageElement | null;
  transition: ViewTransition | null;
  listeners: AbortController;
  timeout: number;
  releaseSnapshot: () => void;
  restoreNames: Array<() => void>;
};

const transitionContext = createContext<{
  navigate: (destination: TransitionRoute) => void;
  isTransitioning: boolean;
} | null>(null);

const snapshotTimeout = 800;
const navigationTimeout = 2400;
const motionQuery = '(prefers-reduced-motion: reduce), (forced-colors: active)';
const mascotName = 'meduza-shared';

function isWelcome(pathname: string): pathname is WelcomeRoute {
  return pathname === '/welcome' || pathname === '/barev';
}

function getMeduza(pathname: TransitionRoute) {
  const image = document.querySelector<HTMLImageElement>(
    isWelcome(pathname)
      ? '#welcome section img[src="/brand/welcome/meduza.webp"]'
      : '[data-transition-meduza] img',
  );
  if (!image) return null;

  const rect = image.getBoundingClientRect();
  const style = getComputedStyle(image);
  return rect.width > 0 &&
    rect.height > 0 &&
    rect.bottom > 0 &&
    rect.right > 0 &&
    rect.top < window.innerHeight &&
    rect.left < window.innerWidth &&
    style.visibility === 'visible' &&
    Number(style.opacity) > 0
    ? image
    : null;
}

function nameElement(request: ActiveNavigation, element: HTMLElement, name: string) {
  const previousName = element.style.getPropertyValue('view-transition-name');
  element.style.setProperty('view-transition-name', name);
  request.restoreNames.push(() => {
    if (previousName) {
      element.style.setProperty('view-transition-name', previousName);
    } else {
      element.style.removeProperty('view-transition-name');
    }
  });
}

function focusRoute(pathname: string) {
  const target = isWelcome(pathname)
    ? document.getElementById('welcome')
    : pathname === '/workspace/choose'
      ? document.querySelector<HTMLElement>('main[aria-labelledby="workspace-title"]')
      : null;
  target?.focus({ preventScroll: true });
}

function cleanUp(request: ActiveNavigation) {
  window.clearTimeout(request.timeout);
  request.listeners.abort();
  request.releaseSnapshot();
  request.restoreNames.forEach((restore) => restore());
  delete document.documentElement.dataset.meduzellarTransition;
  delete document.documentElement.dataset.meduzellarTransitionTheme;
}

export function TransitionCoordinator({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const activeNavigation = useRef<ActiveNavigation | null>(null);
  const previousPathname = useRef(pathname);
  const [isTransitioning, setIsTransitioning] = useState(false);

  const complete = useCallback((request: ActiveNavigation) => {
    if (activeNavigation.current !== request) return;
    activeNavigation.current = null;
    cleanUp(request);
    if (window.location.pathname === request.destination) focusRoute(request.destination);
    setIsTransitioning(false);
  }, []);

  useLayoutEffect(() => {
    const previous = previousPathname.current;
    previousPathname.current = pathname;
    if (previous === pathname) return;

    const request = activeNavigation.current;
    if (!request || request.destination !== pathname) {
      request?.transition?.skipTransition();
      if (request) complete(request);
      focusRoute(pathname);
      return;
    }

    if (!request.transition) {
      complete(request);
      return;
    }

    const finishSnapshot = () => {
      window.clearTimeout(request.timeout);
      request.releaseSnapshot();
    };
    const destination = request.sourceImage ? getMeduza(request.destination) : null;
    if (request.sourceImage && !destination) {
      request.transition.skipTransition();
      finishSnapshot();
      return;
    }
    if (request.destination === '/workspace/choose') {
      const shadow = document.querySelector<HTMLElement>('[data-transition-meduza-shadow]');
      if (destination && shadow) nameElement(request, shadow, 'meduza-shadow');
      for (const card of document.querySelectorAll<HTMLElement>('[data-transition-card]')) {
        nameElement(request, card, `workspace-card-${card.dataset.transitionCard}`);
      }
    }
    if (!destination) {
      finishSnapshot();
      return;
    }

    nameElement(request, destination, mascotName);
    void destination.decode().then(finishSnapshot, () => {
      request.transition?.skipTransition();
      finishSnapshot();
    });
  }, [complete, pathname]);

  useLayoutEffect(
    () => () => {
      const request = activeNavigation.current;
      if (!request) return;
      activeNavigation.current = null;
      request.transition?.skipTransition();
      cleanUp(request);
    },
    [],
  );

  const navigate = useCallback(
    (destination: TransitionRoute) => {
      if (activeNavigation.current || pathname === destination) return;

      const motion = matchMedia(motionQuery);
      const direction: TransitionDirection =
        destination === '/workspace/choose' ? 'forward' : 'reverse';
      const canAnimate =
        (isWelcome(pathname) || pathname === '/workspace/choose') &&
        !motion.matches &&
        !document.hidden &&
        typeof document.startViewTransition === 'function';
      const image = canAnimate ? getMeduza(pathname) : null;
      const request: ActiveNavigation = {
        destination,
        sourceImage: image?.complete && image.naturalWidth > 0 ? image : null,
        transition: null,
        listeners: new AbortController(),
        timeout: 0,
        releaseSnapshot: () => {},
        restoreNames: [],
      };
      activeNavigation.current = request;
      setIsTransitioning(true);

      const issueNavigation = () => {
        if (activeNavigation.current === request) router.push(destination, { scroll: true });
      };

      const navigateImmediately = () => {
        request.timeout = window.setTimeout(() => complete(request), navigationTimeout);
        issueNavigation();
      };
      if (!canAnimate) {
        navigateImmediately();
        return;
      }

      const root = document.documentElement;
      const themePage = document.querySelector<HTMLElement>('[data-theme]');
      root.dataset.meduzellarTransition = direction;
      root.dataset.meduzellarTransitionTheme =
        themePage && getComputedStyle(themePage).colorScheme.includes('dark') ? 'dark' : 'light';

      if (request.sourceImage) {
        nameElement(request, request.sourceImage, mascotName);
        if (direction === 'reverse') {
          const shadow = document.querySelector<HTMLElement>('[data-transition-meduza-shadow]');
          if (shadow) nameElement(request, shadow, 'meduza-shadow');
        }
      }

      const destinationReady = new Promise<void>((resolve) => {
        request.releaseSnapshot = resolve;
      });

      const skip = () => {
        request.transition?.skipTransition();
        request.releaseSnapshot();
      };

      try {
        const transition = document.startViewTransition(async () => {
          issueNavigation();
          await destinationReady;
        });
        request.transition = transition;
        request.timeout = window.setTimeout(skip, snapshotTimeout);
        const options = { signal: request.listeners.signal };
        motion.addEventListener('change', skip, options);
        matchMedia('(prefers-color-scheme: dark)').addEventListener('change', skip, options);
        window.addEventListener('resize', skip, options);
        window.addEventListener(
          'storage',
          (event) => {
            if (!event.key || event.key === 'welcome-theme') skip();
          },
          options,
        );
        window.addEventListener(
          'popstate',
          () => {
            skip();
            complete(request);
          },
          options,
        );
        document.addEventListener(
          'visibilitychange',
          () => {
            if (document.hidden) skip();
          },
          options,
        );

        void transition.ready.catch(skip);
        void transition.finished.then(
          () => complete(request),
          () => complete(request),
        );
      } catch {
        cleanUp(request);
        navigateImmediately();
      }
    },
    [complete, pathname, router],
  );

  return (
    <transitionContext.Provider value={{ navigate, isTransitioning }}>
      {children}
    </transitionContext.Provider>
  );
}

export function TransitionLink({
  href,
  children,
  className,
  ...props
}: {
  href: TransitionRoute;
  children: ReactNode;
  className?: string | undefined;
  'aria-label'?: string;
}) {
  const context = useContext(transitionContext);
  if (!context) throw new Error('TransitionLink must be inside TransitionCoordinator.');

  return (
    <Link
      href={href}
      className={className}
      aria-disabled={context.isTransitioning || undefined}
      onNavigate={(event) => {
        event.preventDefault();
        context.navigate(href);
      }}
      {...props}
    >
      {children}
    </Link>
  );
}
