import { acfanImageHost, type AcfanImageContext } from "./client";

type Json = Record<string, unknown>;

export type AcfanVideo = {
  id: string;
  title: string;
  cover: string;
  banner: string;
  tags: string[];
  episodeLabel: string;
  watchCount: number;
  likeCount: number;
  commentCount: number;
  isPremium: boolean;
  contentKind: "anime" | "video" | "shortVideo";
  videoUrl: string;
  hevcVideoUrl: string;
  authKey: string;
  canWatch: boolean;
  raw: Json;
};

export type AcfanEpisode = { id: string; title: string; index: number };
export type AcfanCdnLine = { id: string; name: string; domain: string };
export type AcfanDetail = AcfanVideo & {
  synopsis: string;
  episodes: AcfanEpisode[];
  cdnList: AcfanCdnLine[];
  uploader: string;
  createdAt: string;
};

export type AcfanSection = { id: string; title: string; subtitle: string; items: AcfanVideo[] };
export type AcfanCategory = { id: string; title: string };
export type AcfanComment = {
  id: string;
  author: string;
  authorId: string;
  avatar: string;
  content: string;
  createdAt: string;
  likeCount: number;
  replyCount: number;
  replies: AcfanComment[];
  images: string[];
};
export type AcfanPost = {
  id: string;
  authorId: string;
  author: string;
  avatar: string;
  content: string;
  createdAt: string;
  images: string[];
  video: {
    path: string;
    authKey: string;
    cover: string;
    title: string;
    width: number;
    height: number;
    isLocked: boolean;
  } | null;
  topics: { id?: string; name: string }[];
  views: number;
  likeCount: number;
  commentCount: number;
  isLiked: boolean;
  isFollowing: boolean;
};

function isObject(value: unknown): value is Json {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function num(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function str(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

function pickString(object: Json, keys: string[]): string {
  for (const key of keys) {
    const value = object[key];
    if (Array.isArray(value)) {
      for (const item of value) {
        const text = str(item);
        if (text) return text;
      }
    } else {
      const text = str(value);
      if (text) return text;
    }
  }
  return "";
}

function pickNumber(object: Json, keys: string[], fallback = 0): number {
  for (const key of keys) {
    if (object[key] !== undefined && object[key] !== null && object[key] !== "") {
      const n = Number(object[key]);
      if (Number.isFinite(n)) return n;
    }
  }
  return fallback;
}

export function pickStringList(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === "string") return item.trim();
        if (isObject(item)) return pickString(item, ["name", "title", "tagTitle"]);
        return "";
      })
      .filter(Boolean);
  }
  const text = str(value);
  if (!text) return [];
  return text
    .split(/[,，]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function imageString(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = imageString(item);
      if (found) return found;
    }
    return "";
  }
  if (isObject(value)) {
    return pickString(value, [
      "url",
      "path",
      "src",
      "image",
      "coverImg",
      "verticalCoverImg",
      "coverPicture",
      "imgUrl",
    ]);
  }
  return "";
}

function firstImage(...values: unknown[]): unknown {
  for (const value of values) {
    if (imageString(value)) return value;
  }
  return undefined;
}

export function resolveImage(value: unknown, context: AcfanImageContext = {}): string {
  const raw = imageString(value);
  if (!raw) return "";
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw.startsWith("//")) return `https:${raw}`;
  if (raw.startsWith("data:") || raw.startsWith("blob:")) return raw;
  const host = acfanImageHost(context.authImageCdn || context.domain);
  return `${host}/${raw.replace(/^\/+/, "")}`;
}

/** Depth-first search for the first non-empty array under one of the keys. */
export function findArray(value: unknown, keys: string[], depth = 0): unknown[] {
  if (depth > 5) return [];
  if (Array.isArray(value)) return value;
  if (!isObject(value)) return [];
  for (const key of keys) {
    if (Array.isArray(value[key])) return value[key] as unknown[];
  }
  for (const key of [...keys, "data", "result", "value"]) {
    const nested = value[key];
    if (nested && typeof nested === "object") {
      const result = findArray(nested, keys, depth + 1);
      if (result.length) return result;
    }
  }
  return [];
}

function findDetailObject(value: unknown, depth = 0): Json | null {
  if (depth > 6 || !isObject(value)) return null;
  if (
    pickString(value, ["videoId", "videoID", "animeId", "id"]) &&
    pickString(value, ["title", "videoTitle", "videoName", "name"])
  ) {
    return value;
  }
  for (const key of ["data", "result", "video", "videoInfo", "videoDetail", "detail", "item", "anime"]) {
    const nested = value[key];
    if (isObject(nested)) {
      const found = findDetailObject(nested, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

function contentKindFrom(object: Json): AcfanVideo["contentKind"] {
  if (object.isAnime === true || num(object.categoryType) === 3) return "anime";
  if (object.videoMark === 2) return "shortVideo";
  return "video";
}

export function normalizeVideo(
  raw: unknown,
  context: AcfanImageContext = {},
  kindHint?: AcfanVideo["contentKind"],
): AcfanVideo | null {
  if (!isObject(raw)) return null;
  const id = pickString(raw, ["videoId", "videoID", "animeId", "id"]);
  const title = pickString(raw, ["title", "videoTitle", "videoName", "name"]);
  if (!id || !title) return null;
  const cover = resolveImage(
    firstImage(
      raw.authVerticalImg,
      raw.verticalImg,
      raw.verticalCoverImg,
      raw.authCoverImg,
      raw.coverImg,
      raw.poster,
      raw.coverPicture,
      raw.cover,
    ),
    context,
  );
  const banner = resolveImage(
    firstImage(
      raw.authCoverImg,
      raw.coverImg,
      raw.horizontalImg,
      raw.banner,
      raw.backImg,
      raw.authVerticalImg,
      raw.verticalImg,
    ),
    context,
  );
  const tags = pickStringList(raw.tagTitles ?? raw.tags ?? raw.classifyTitles ?? raw.tagList);
  const subtitle = pickString(raw, ["subtitle", "serialName", "remark", "updateTitle", "episodeTitle"]);
  const price = pickNumber(raw, ["disPrice", "price"], 0);
  return {
    id,
    title,
    cover,
    banner,
    tags,
    episodeLabel: subtitle,
    watchCount: pickNumber(raw, ["fakeWatchNum", "watchNum", "playCount", "views"]),
    likeCount: pickNumber(raw, ["fakeLikes", "likeNum", "likes"]),
    commentCount: pickNumber(raw, ["commentNum", "commentCount"]),
    isPremium: price > 0 || raw.isVip === true || raw.needPay === true,
    contentKind: kindHint ?? contentKindFrom(raw),
    videoUrl: pickString(raw, ["videoUrl", "videoURL", "playUrl", "path", "previewUrl", "url"]),
    hevcVideoUrl: pickString(raw, ["hevcVideoUrl"]),
    authKey: pickString(raw, ["authKey", "auth_key"]),
    canWatch: typeof raw.canWatch === "boolean" ? raw.canWatch : Boolean(pickString(raw, ["videoUrl", "playUrl"])),
    raw,
  };
}

export function normalizeVideoList(
  value: unknown,
  context: AcfanImageContext = {},
  kindHint?: AcfanVideo["contentKind"],
): AcfanVideo[] {
  return findArray(value, ["videoList", "list", "records", "rows", "items", "videos", "data"])
    .map((item) => normalizeVideo(item, context, kindHint))
    .filter((item): item is AcfanVideo => Boolean(item));
}

export function normalizeSections(
  value: unknown,
  context: AcfanImageContext = {},
  kindHint?: AcfanVideo["contentKind"],
): AcfanSection[] {
  const stations = Array.isArray(value) ? value : findArray(value, ["data", "stations", "stationList", "list", "records"]);
  const sections: AcfanSection[] = [];
  stations.forEach((station, index) => {
    if (!isObject(station)) return;
    const items = findArray(
      station,
      ["videoList", "comicsBaseList", "comicsList", "videos", "items", "list", "records"],
    )
      .map((item) => normalizeVideo(item, context, kindHint))
      .filter((item): item is AcfanVideo => Boolean(item));
    if (!items.length) return;
    const title = pickString(station, ["stationName", "title", "name", "stationTitle"]) || "推荐";
    const stationId = pickString(station, ["stationId", "stationID", "id"]);
    sections.push({
      id: stationId || `${index}-${title}`,
      title,
      subtitle: pickString(station, ["subtitle", "info", "description"]),
      items,
    });
  });
  return sections;
}

export function normalizeCategories(value: unknown): AcfanCategory[] {
  return findArray(value, ["list", "classTypeList", "classifyList", "records", "items"])
    .map((item) => {
      if (!isObject(item)) return null;
      const id = pickString(item, ["classifyId", "classTypeId", "id", "typeId"]);
      const title = pickString(item, ["classifyTitle", "classTypeTitle", "title", "name"]);
      if (!id || !title) return null;
      return { id, title };
    })
    .filter((item): item is AcfanCategory => Boolean(item));
}

export function normalizeDetail(value: unknown, context: AcfanImageContext = {}): AcfanDetail | null {
  const object = findDetailObject(value);
  if (!object) return null;
  const video = normalizeVideo(object, context);
  if (!video) return null;
  const currentId = pickString(object, ["videoId", "animeId", "id"]) || video.id;
  const episodeValues = object.videoSerialIds ?? object.episodes ?? object.serialList ?? object.chapterList;
  const episodes: AcfanEpisode[] = [];
  if (Array.isArray(episodeValues)) {
    episodeValues.forEach((entry, index) => {
      const order = index + 1;
      if (typeof entry === "string" || typeof entry === "number") {
        episodes.push({ id: String(entry), title: `第 ${order} 集`, index: order });
      } else if (isObject(entry)) {
        const id = pickString(entry, ["videoId", "id", "episodeId", "chapterId"]);
        if (id) {
          episodes.push({
            id,
            title: pickString(entry, ["title", "name", "episodeTitle", "chapterTitle"]) || `第 ${order} 集`,
            index: num(entry.index ?? entry.sort ?? entry.episode, order),
          });
        }
      }
    });
  }
  if (!episodes.length && video.canWatch) {
    episodes.push({ id: currentId, title: "正片", index: 1 });
  } else if (video.canWatch && !episodes.some((episode) => episode.id === currentId)) {
    episodes.push({ id: currentId, title: `第 ${episodes.length + 1} 集`, index: episodes.length + 1 });
  }
  episodes.sort((a, b) => a.index - b.index);
  const cdnList: AcfanCdnLine[] = [];
  if (Array.isArray(object.cdnList)) {
    object.cdnList.forEach((line, index) => {
      if (!isObject(line)) return;
      const id = pickString(line, ["id", "cdnId", "lineId"]) || String(index);
      cdnList.push({
        id,
        name: pickString(line, ["line", "name", "title"]) || `线路 ${id}`,
        domain: pickString(line, ["domain", "host"]),
      });
    });
  }
  return {
    ...video,
    synopsis: pickString(object, ["info", "desc", "description", "content", "introduction", "intro", "summary"]),
    episodes,
    cdnList,
    uploader: pickString(object, ["nickName", "uploaderName", "authorName", "userName"]),
    createdAt: pickString(object, ["createdAt", "releaseDate", "publishTime", "year"]),
  };
}

function normalizeCommentItem(raw: unknown, context: AcfanImageContext): AcfanComment | null {
  if (!isObject(raw)) return null;
  const id = pickString(raw, ["commentId", "commentID", "id"]);
  const content = pickString(raw, ["content", "comment", "text"]);
  if (!id || !content) return null;
  const repliesRaw = raw.reply ?? raw.replies ?? raw.children;
  const replies = Array.isArray(repliesRaw)
    ? repliesRaw
        .map((item) => normalizeCommentItem(item, context))
        .filter((item): item is AcfanComment => Boolean(item))
    : [];
  const images: string[] = [];
  const imageList = raw.authImageList ?? raw.imageList ?? raw.images;
  if (Array.isArray(imageList)) {
    for (const image of imageList) {
      const url = resolveImage(image, context);
      if (url) images.push(url);
    }
  } else {
    const gif = resolveImage(raw.gifUrl ?? raw.img ?? raw.imageUrl, context);
    if (gif) images.push(gif);
  }
  return {
    id,
    author: pickString(raw, ["nickName", "nickname", "userName", "author", "name"]) || "用户",
    authorId: pickString(raw, ["userId", "userID", "uid"]),
    avatar: resolveImage(raw.logo ?? raw.avatar ?? raw.avatarUrl ?? raw.userLogo, context),
    content,
    createdAt: pickString(raw, ["createdAt", "createTime", "time", "date"]),
    likeCount: pickNumber(raw, ["fakeLikes", "likeNum", "likes"]),
    replyCount: pickNumber(raw, ["replyNum", "replyCount"], replies.length),
    replies,
    images,
  };
}

export function normalizeComments(value: unknown, context: AcfanImageContext = {}): AcfanComment[] {
  return findArray(value, ["data", "list", "commentList", "comments", "records", "items"])
    .map((item) => normalizeCommentItem(item, context))
    .filter((item): item is AcfanComment => Boolean(item));
}

function findPostObject(value: unknown, depth = 0): Json | null {
  if (depth > 6 || !isObject(value)) return null;
  if (pickString(value, ["dynamicId", "dynamicID", "postId"])) return value;
  for (const key of ["data", "result", "detail", "dynamic", "item"]) {
    const nested = value[key];
    if (isObject(nested)) {
      const found = findPostObject(nested, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

function normalizePostObject(object: Json, context: AcfanImageContext): AcfanPost | null {
  const id = pickString(object, ["dynamicId", "dynamicID", "postId", "id"]);
  if (!id) return null;
  const images: string[] = [];
  const imageValues =
    object.authDynamicImg ?? object.dynamicImg ?? object.authImageList ?? object.imageList ?? object.images;
  if (Array.isArray(imageValues)) {
    for (const image of imageValues) {
      const url = resolveImage(image, context);
      if (url) images.push(url);
    }
  } else {
    const url = resolveImage(object.dynamicImg ?? object.image ?? object.cover, context);
    if (url) images.push(url);
  }
  let video: AcfanPost["video"] = null;
  if (isObject(object.video)) {
    const v = object.video;
    const path = pickString(v, ["videoUrl", "videoURL", "path", "url"]);
    if (path) {
      const price = pickNumber(object, ["price", "gold"]);
      const unlocked = object.isUnlock === true || object.unlocked === true;
      video = {
        path,
        authKey: pickString(v, ["authKey", "auth_key"]),
        cover: resolveImage(
          firstImage(v.authCoverImg, v.coverImg, v.cover, v.poster),
          context,
        ),
        title: pickString(v, ["title", "videoTitle", "name"]),
        width: pickNumber(v, ["width", "videoWidth"]),
        height: pickNumber(v, ["height", "videoHeight"]),
        isLocked: price > 0 && !unlocked,
      };
    }
  }
  const topics: AcfanPost["topics"] = [];
  const rawTopics = object.coteries ?? object.topics ?? object.topicList;
  if (Array.isArray(rawTopics)) {
    for (const topic of rawTopics) {
      if (!isObject(topic)) continue;
      const name = pickString(topic, ["name", "title"]);
      if (name) topics.push({ id: pickString(topic, ["id", "topicId", "coterieId"]) || undefined, name });
    }
  }
  return {
    id,
    authorId: pickString(object, ["userId", "userID", "uid"]),
    author: pickString(object, ["nickName", "nickname", "userName", "author", "name"]) || "用户",
    avatar: resolveImage(object.authLogo ?? object.logo ?? object.avatar ?? object.avatarUrl, context),
    content: pickString(object, ["content", "text", "description"]),
    createdAt: pickString(object, ["checkAt", "createdAt", "createTime", "publishTime", "time"]),
    images,
    video,
    topics,
    views: pickNumber(object, ["lookedNum", "viewCount", "views"]),
    likeCount: pickNumber(object, ["fakeLikes", "likeNum", "likes"]),
    commentCount: pickNumber(object, ["commentNum", "commentCount"]),
    isLiked: object.isLike === true || object.liked === true,
    isFollowing: object.isAttention === true || object.isFollowing === true || object.followed === true,
  };
}

export function normalizePosts(value: unknown, context: AcfanImageContext = {}): AcfanPost[] {
  const list = findArray(value, ["data", "list", "records", "items", "dynamicList"]);
  return list
    .map((item) => normalizePostObject(findPostObject(item) ?? (isObject(item) ? item : {}), context))
    .filter((item): item is AcfanPost => Boolean(item));
}

export function normalizePost(value: unknown, context: AcfanImageContext = {}): AcfanPost | null {
  const object = findPostObject(value);
  if (!object) return null;
  return normalizePostObject(object, context);
}

export function normalizeTopics(value: unknown): { id?: string; name: string }[] {
  const topics: { id?: string; name: string }[] = [];
  for (const item of findArray(value, ["data", "list", "records", "items", "coteries"])) {
    if (!isObject(item)) continue;
    const name = pickString(item, ["name", "title", "coterieName", "topicName"]);
    if (!name) continue;
    const id = pickString(item, ["id", "coterieId", "topicId"]);
    topics.push(id ? { id, name } : { name });
  }
  return topics;
}

export function normalizeCdnLines(value: unknown): AcfanCdnLine[] {
  const lines: AcfanCdnLine[] = [];
  for (const item of findArray(value, ["cdnList", "list", "lines", "items"])) {
    if (!isObject(item)) continue;
    const id = pickString(item, ["id", "cdnId", "lineId"]);
    if (!id) continue;
    lines.push({
      id,
      name: pickString(item, ["line", "name", "title"]) || `线路 ${id}`,
      domain: pickString(item, ["domain", "host"]),
    });
  }
  return lines;
}
