import { z } from 'zod';
import { EntityIdSchema, IsoDateTimeSchema, SlugSchema } from './common';

export const TeamMemberRoleSchema = z.enum(['LEAD', 'COORDINATOR', 'MEMBER']);
export type TeamMemberRole = z.infer<typeof TeamMemberRoleSchema>;

export const DepartmentSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  unitId: EntityIdSchema.nullable(),
  name: z.string().min(2).max(160),
  slug: SlugSchema,
  code: z.string().max(32).nullable(),
  description: z.string().nullable(),
  isActive: z.boolean(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Department = z.infer<typeof DepartmentSchema>;
export const CreateDepartmentSchema = DepartmentSchema.pick({ unitId: true, name: true, slug: true, code: true, description: true }).partial({ unitId: true, code: true, description: true });
export type CreateDepartmentInput = z.infer<typeof CreateDepartmentSchema>;
export const UpdateDepartmentSchema = CreateDepartmentSchema.partial().extend({ isActive: z.boolean().optional() });
export type UpdateDepartmentInput = z.infer<typeof UpdateDepartmentSchema>;

export const TeamSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  departmentId: EntityIdSchema.nullable(),
  unitId: EntityIdSchema.nullable(),
  leaderUserId: EntityIdSchema.nullable(),
  name: z.string().min(2).max(160),
  slug: SlugSchema,
  description: z.string().nullable(),
  isActive: z.boolean(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type Team = z.infer<typeof TeamSchema>;
export const CreateTeamSchema = TeamSchema.pick({ departmentId: true, unitId: true, leaderUserId: true, name: true, slug: true, description: true }).partial({ departmentId: true, unitId: true, leaderUserId: true, description: true });
export type CreateTeamInput = z.infer<typeof CreateTeamSchema>;
export const UpdateTeamSchema = CreateTeamSchema.partial().extend({ isActive: z.boolean().optional() });
export type UpdateTeamInput = z.infer<typeof UpdateTeamSchema>;

export const TeamMemberSchema = z.object({
  id: EntityIdSchema,
  organizationId: EntityIdSchema,
  teamId: EntityIdSchema,
  userId: EntityIdSchema,
  unitId: EntityIdSchema.nullable(),
  roleInTeam: TeamMemberRoleSchema,
  jobTitle: z.string().max(160).nullable(),
  joinedAt: IsoDateTimeSchema,
  isActive: z.boolean(),
  createdAt: IsoDateTimeSchema,
  updatedAt: IsoDateTimeSchema,
});
export type TeamMember = z.infer<typeof TeamMemberSchema>;
export const CreateTeamMemberSchema = TeamMemberSchema.pick({ teamId: true, userId: true, unitId: true, roleInTeam: true, jobTitle: true }).partial({ unitId: true, roleInTeam: true, jobTitle: true });
export type CreateTeamMemberInput = z.infer<typeof CreateTeamMemberSchema>;
export const UpdateTeamMemberSchema = CreateTeamMemberSchema.omit({ teamId: true, userId: true }).partial().extend({ isActive: z.boolean().optional() });
export type UpdateTeamMemberInput = z.infer<typeof UpdateTeamMemberSchema>;
