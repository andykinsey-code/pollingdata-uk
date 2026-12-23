/**
 * Buffer GraphQL API & Direct tus Upload Client
 *
 * Implements:
 * 1. getScheduledPosts: Paginated GraphQL query for scheduled post counts and dueAt timestamps
 * 2. uploadPngToBuffer: Single-request tus 1.0.0 upload to https://uploads.buffer.com/uploads
 * 3. createBufferPost: GraphQL mutation for immediate ("shareNow") or custom scheduled posts
 */

export interface BufferScheduledPost {
  id: string;
  dueAt: string;
}

export interface GetScheduledPostsResult {
  count: number;
  dueAts: string[];
  posts: BufferScheduledPost[];
}

export interface CreatePostParams {
  channelId: string;
  text: string;
  mode: "shareNow" | "customScheduled";
  dueAt?: string; // ISO 8601 UTC string required if mode === "customScheduled"
  assetId: string;
  service?: "twitter" | "facebook";
  apiKey: string;
}

export interface CreatePostResult {
  id: string;
  text: string;
  dueAt?: string;
  assets?: Array<{ id: string; mimeType?: string }>;
}

export class BufferApiError extends Error {
  statusCode?: number;
  retryAfterSeconds?: number;

  constructor(
    message: string,
    statusCode?: number,
    retryAfterSeconds?: number
  ) {
    super(message);
    this.name = "BufferApiError";
    this.statusCode = statusCode;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

/**
 * Encodes string to base64 in a standard environment (Workers, Node, Browser)
 */
function toBase64(str: string): string {
  if (typeof btoa === "function") {
    return btoa(str);
  }
  return Buffer.from(str, "utf-8").toString("base64");
}

/**
 * Retrieves scheduled posts for a channel, paginating until all are retrieved.
 */
export async function getScheduledPosts(
  orgId: string,
  channelId: string,
  apiKey: string
): Promise<GetScheduledPostsResult> {
  const query = `
    query GetScheduled($orgId: OrganizationId!, $channelId: ChannelId!, $after: String) {
      posts(
        first: 20
        after: $after
        input: {
          organizationId: $orgId
          filter: { status: [scheduled], channelIds: [$channelId] }
        }
      ) {
        edges {
          node {
            id
            dueAt
          }
        }
        pageInfo {
          hasNextPage
          endCursor
        }
      }
    }
  `;

  const posts: BufferScheduledPost[] = [];
  let afterCursor: string | null = null;
  let hasNext = true;

  while (hasNext) {
    const res = await fetch("https://api.buffer.com", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        query,
        variables: {
          orgId,
          channelId,
          after: afterCursor,
        },
      }),
    });

    if (res.status === 429) {
      const retryAfter = Number(res.headers.get("Retry-After") || "60");
      throw new BufferApiError("Buffer GraphQL Rate Limit", 429, retryAfter);
    }

    if (!res.ok) {
      throw new BufferApiError(
        `Buffer GraphQL query failed (${res.status}): ${await res.text()}`,
        res.status
      );
    }

    const json = (await res.json()) as any;
    if (json.errors && json.errors.length > 0) {
      throw new BufferApiError(
        `Buffer GraphQL errors: ${JSON.stringify(json.errors)}`,
        500
      );
    }

    const postData = json.data?.posts;
    const edges = postData?.edges || [];
    for (const edge of edges) {
      if (edge.node) {
        posts.push({
          id: edge.node.id,
          dueAt: edge.node.dueAt,
        });
      }
    }

    hasNext = Boolean(postData?.pageInfo?.hasNextPage);
    afterCursor = postData?.pageInfo?.endCursor || null;
  }

  const dueAts = posts.map((p) => p.dueAt).filter(Boolean);
  return {
    count: posts.length,
    dueAts,
    posts,
  };
}

/**
 * Uploads a PNG buffer to Buffer's tus 1.0.0 endpoint in a single request.
 * Returns the asset ID.
 */
export async function uploadPngToBuffer(
  pngBytes: ArrayBuffer,
  filename: string,
  orgId: string,
  apiKey: string
): Promise<string> {
  const metadata = `filename ${toBase64(filename)},organizationId ${toBase64(orgId)}`;

  const res = await fetch("https://uploads.buffer.com/uploads", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Tus-Resumable": "1.0.0",
      "Content-Type": "application/offset+octet-stream",
      "Upload-Length": String(pngBytes.byteLength),
      "Upload-Metadata": metadata,
    },
    body: pngBytes,
  });

  if (res.status === 403) {
    throw new BufferApiError(
      "Buffer upload 403 Forbidden: check that BUFFER_APP API key has assets:write and assets:read scopes.",
      403
    );
  }

  if (res.status === 429) {
    const retryAfter = Number(res.headers.get("Retry-After") || "60");
    throw new BufferApiError(
      `Buffer upload rate limit exceeded. Retry after ${retryAfter}s`,
      429,
      retryAfter
    );
  }

  if (res.status !== 200 && res.status !== 201) {
    const errText = await res.text();
    throw new BufferApiError(
      `Buffer tus upload failed with status ${res.status}: ${errText}`,
      res.status
    );
  }

  const data = (await res.json()) as any;
  if (!data?.id) {
    throw new BufferApiError(
      `Buffer tus upload returned no asset ID: ${JSON.stringify(data)}`,
      500
    );
  }

  return data.id;
}

/**
 * Creates a post on Buffer (shareNow or customScheduled) with an uploaded image asset.
 */
export async function createBufferPost(
  params: CreatePostParams
): Promise<CreatePostResult> {
  const { channelId, text, mode, dueAt, assetId, service, apiKey } = params;

  // Enforce ≤ 280 characters for Twitter/X
  const cleanText =
    service === "twitter" && text.length > 280
      ? text.slice(0, 277) + "..."
      : text;

  const mutation = `
    mutation CreatePost($input: CreatePostInput!) {
      createPost(input: $input) {
        ... on PostActionSuccess {
          post {
            id
            text
            dueAt
            assets {
              id
              mimeType
            }
          }
        }
        ... on MutationError {
          message
        }
      }
    }
  `;

  const input: Record<string, any> = {
    channelId,
    text: cleanText,
    schedulingType: "automatic",
    mode,
    assets: [{ image: { id: assetId } }],
  };

  if (mode === "customScheduled") {
    if (!dueAt) {
      throw new Error("dueAt ISO string is required when mode is customScheduled");
    }
    input.dueAt = dueAt;
  }

  // Metadata: Facebook requires type "post". Do NOT set linkAttachment when assets are present!
  if (service === "facebook") {
    input.metadata = { facebook: { type: "post" } };
  }

  const res = await fetch("https://api.buffer.com", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      query: mutation,
      variables: { input },
    }),
  });

  if (res.status === 429) {
    const retryAfter = Number(res.headers.get("Retry-After") || "60");
    throw new BufferApiError("Buffer CreatePost Rate Limit", 429, retryAfter);
  }

  if (!res.ok) {
    throw new BufferApiError(
      `Buffer createPost HTTP error (${res.status}): ${await res.text()}`,
      res.status
    );
  }

  const json = (await res.json()) as any;
  if (json.errors && json.errors.length > 0) {
    throw new BufferApiError(
      `Buffer createPost GraphQL errors: ${JSON.stringify(json.errors)}`,
      500
    );
  }

  const createPostData = json.data?.createPost;
  if (!createPostData) {
    throw new BufferApiError("Buffer createPost returned empty response", 500);
  }

  if (createPostData.message) {
    throw new BufferApiError(
      `Buffer MutationError: ${createPostData.message}`,
      400
    );
  }

  if (!createPostData.post?.id) {
    throw new BufferApiError(
      `Buffer post creation failed: ${JSON.stringify(createPostData)}`,
      500
    );
  }

  return createPostData.post;
}
