import data from "./catalog.json";

export const catalog = data;
export const categories = [
  "Internship",
  "Hackathon",
  "Certification",
  "Research",
  "Event",
  "Open source",
] as const;
export type Category = (typeof categories)[number];
export type Opportunity = (typeof data.items)[number];
export type Company = (typeof data.companies)[number];
export type Hub = {
  id: string;
  name: string;
  kind: string;
  description: string;
  website: string;
  discord?: string;
  whatsapp?: string;
};
export type Repository = (typeof data.repos)[number];
export type Directory = {
  companies: Company[];
  hubs: Hub[];
  repos: Repository[];
};
export type Account = {
  id: string;
  name: string;
  admin: boolean;
  bookmarks: string[];
  follows: string[];
};
export type Notice = {
  id: string;
  message: string;
  seen: boolean;
  created_at: number;
};
export type Submission = Pick<
  Opportunity,
  "title" | "company" | "category" | "description" | "location" | "url"
>;
export type IssueListing = {
  issues: { number: number; title: string; url: string }[];
  available: boolean;
  stale: boolean;
};
