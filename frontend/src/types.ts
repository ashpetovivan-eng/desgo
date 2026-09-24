export interface User {
  id: string;
  email: string;
  username: string;
  first_name: string;
  last_name: string;
  avatar_url: string;
  role: string;
  balance: number;
  frozen_balance?: number;
  moderation_status?: 'draft' | 'pending' | 'approved' | 'rejected';
  moderation_reason?: string;
  role_selected?: boolean;
  rating: number;
  reviews_count: number;
}
export interface Category {
  allowed_extensions: string[];
  id: string;
  name: string;
  slug: string;
}
export interface DesignerProfile {
  user_id: string;
  display_name: string;
  bio: string;
  skills: string[];
  min_budget: number;
  max_budget: number;
  is_verified: boolean;
  is_moderated: boolean;
  portfolio_count: number;
}
export interface Portfolio {
  id: string;
  file_url: string;
  description: string;
}
export interface Review {
  id: string;
  order_id: string;
  rating: number;
  text: string;
  is_moderated: boolean;
  is_approved: boolean;
}
export interface Designer extends User {
  specializations?: string[];
  profile: DesignerProfile;
  portfolio: Portfolio[];
  reviews: Review[];
}
export interface OrderResponse {
  id: string;
  message: string;
  status: string;
  designer: User;
  profile: DesignerProfile;
}
export interface OrderFile {
  id: string;
  file_url: string;
  description: string;
  file_type: string;
}
export interface Appeal {
  id: string;
  order_id: string;
  reason: string;
  status: string;
  resolution: string;
}
export interface Order {
  updated_at: string;
  allowed_extensions: string[];
  id: string;
  title: string;
  description: string;
  category_id: string;
  budget: number;
  final_price: number;
  revision_package: string;
  revision_count: number;
  deadline_hours: number;
  status: string;
  customer_id: string;
  assigned_designer_id: string | null;
  created_at: string;
  assigned_at: string | null;
  first_submitted_at: string | null;
  responses_count: number;
  responses: OrderResponse[];
  files: OrderFile[];
  customer: User;
  review: Review | null;
  appeal: Appeal | null;
}
export interface ChatMessage {
  sender_name?: string;
  sender_role?: string;
  id: string;
  sender_id: string;
  text: string;
  attachments: string[];
  created_at: string;
  is_read: boolean;
}
export interface Upload {
  file_url: string;
  original_name: string;
  file_type: string;
}
export interface Transaction {
  id: string;
  amount: number;
  type: string;
  description: string;
  created_at: string;
}
