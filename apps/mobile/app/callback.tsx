import { useRouter } from 'expo-router';
import { useEffect } from 'react';

/**
 * Android's Apple sign-in returns to the app at `muslimgive://callback` (spec 9.4). The sign-in
 * code reads that link itself, but the router also sees it and opens this route; it has nothing to
 * show, so it goes straight back to where the person was.
 */
export default function AppleCallback(): null {
  const router = useRouter();
  useEffect(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [router]);
  return null;
}
