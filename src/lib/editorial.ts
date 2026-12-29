import data from "../../content/editorial.json";
import posts from "../../content/editorial-posts.generated.json";
export const EDITORIAL = { ...data, posts };
export const SOLUTIONS = data.solutions;
export const POSTS = posts;
export const PUBLISHED_POSTS = posts.filter((post) => post.status === "published");
