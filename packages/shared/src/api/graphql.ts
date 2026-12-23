import { validateResponse } from './cosmos';

/** Runs one of Spotify's persisted GraphQL queries by name; the shape of `T` is the caller's guess. */
export const gql = async <T = unknown>(
  // Spicetify's list of query names is incomplete.
  name: Spicetify.GraphQL.Query | (string & {}),
  variables: Record<string, unknown>,
): Promise<T> => {
  const raw = await Spicetify.GraphQL.Request(Spicetify.GraphQL.Definitions[name], variables);
  const response = validateResponse<T & { data?: unknown }>(raw, name, true);
  // Data beside `errors` is still usable; a refused query, such as a rate limit, has none.
  if (response.data == null) throw new Error(`${name}: no data`);
  return response;
};
