import { SPOTIFY_URI, spotifyImageUrl, parseUserId } from '../lib/spotify';
import { getFollowers, getFollowing, type ProfileEntry } from './profile-view';
import { isRateLimited } from './cosmos';

export type ProfileRef = { uri: string; name: string; imageUrl?: string };

/** `friends` is everyone in either list, once each. */
type SocialGraph = {
  following: ProfileRef[];
  followers: ProfileRef[];
  friends: ProfileRef[];
  incomplete: boolean;
  followingComplete?: boolean;
  followersComplete?: boolean;
  rateLimited: boolean;
};

const toProfileRefs = (entries: ProfileEntry[]): ProfileRef[] => {
  const byUri = new Map<string, ProfileRef>();
  for (const entry of entries) {
    if (!entry.uri?.startsWith(SPOTIFY_URI.USER) || byUri.has(entry.uri)) continue;
    byUri.set(entry.uri, {
      uri: entry.uri,
      name: entry.name ?? entry.uri,
      imageUrl: spotifyImageUrl(entry.image_url),
    });
  }
  return [...byUri.values()];
};

/** Following and followers for the given profile, defaulting to the signed-in user. */
export const listSocialGraph = async (profileUri?: string): Promise<SocialGraph> => {
  const uri = profileUri ?? (await Spicetify.Platform.UserAPI.getUser())?.uri;
  const id = uri ? parseUserId(uri) : '';
  if (!id)
    return { following: [], followers: [], friends: [], incomplete: false, rateLimited: false };

  const [following, followers] = await Promise.allSettled([getFollowing(id), getFollowers(id)]);
  const rateLimited = [following, followers].some(
    (result) => result.status === 'rejected' && isRateLimited(result.reason),
  );
  if (
    following.status === 'rejected' &&
    followers.status === 'rejected' &&
    (!profileUri || !rateLimited)
  )
    throw following.reason;

  const out = toProfileRefs(following.status === 'fulfilled' ? following.value : []);
  const ins = toProfileRefs(followers.status === 'fulfilled' ? followers.value : []);
  const friends = [...new Map([...out, ...ins].map((p) => [p.uri, p])).values()];
  return {
    following: out,
    followers: ins,
    friends,
    followersComplete: followers.status === 'fulfilled',
    followingComplete: following.status === 'fulfilled',
    incomplete: following.status === 'rejected' || followers.status === 'rejected',
    rateLimited,
  };
};
