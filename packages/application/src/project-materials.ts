import {
  type ActorContext,
  DomainError,
  requireTitle,
} from "@arclattice/domain";
import type {
  AuthorizationService,
  Clock,
  IdGenerator,
  UnitOfWork,
} from "./index";
import {
  type LibraryInput,
  LibraryService,
  type LibraryStore,
} from "./library";
import { LocalBodyUnavailableError } from "./local-body-availability";
import { stableEntityIds } from "./stable-entity-ids";

export interface ProjectMaterial {
  id: string;
  workspaceId: string;
  projectId: string;
  kind: "SPACE" | "DOCUMENT" | "FILE";
  ownership: "OWNED" | "LINKED";
  targetId: string | null;
  title: string;
  mime: string | null;
  size: number;
  version: number;
  updatedBy: string;
  updatedAt: string;
  deletedAt: string | null;
  role?: "PRIMARY" | "SUPPORTING" | "REFERENCE";
  inheritToChildren?: boolean;
}
export interface ProjectKnowledgeBinding {
  id: string;
  workspaceId: string;
  projectId: string;
  spaceId: string;
  ownership: "OWNED" | "LINKED";
  role: "PRIMARY" | "SUPPORTING" | "REFERENCE";
  inheritToChildren: boolean;
  version: number;
  createdBy: string;
  updatedAt: string;
}
export interface ProjectActivity {
  id: string;
  projectId: string;
  materialId: string;
  principalId: string;
  type: string;
  occurredAt: string;
}
export interface ProjectStore {
  list(): Promise<ProjectMaterial[]>;
  get(id: string): Promise<ProjectMaterial>;
  save(
    material: ProjectMaterial,
    expected: number,
    base64?: string,
  ): Promise<void>;
  file(id: string): Promise<string>;
  activity(projectId: string): Promise<ProjectActivity[]>;
}
export function selectWritableProjectSpace(
  bindings: readonly ProjectKnowledgeBinding[],
  spaces: readonly { id: string; deletedAt: string | null }[],
): ProjectKnowledgeBinding | null {
  const live = new Set(
    spaces.filter((space) => !space.deletedAt).map((space) => space.id),
  );
  const primary = bindings.filter(
    (binding) => binding.role === "PRIMARY" && live.has(binding.spaceId),
  );
  if (primary.length > 1)
    throw new DomainError("VALIDATION_ERROR", { field: "projectSpaces" });
  return primary[0] ?? null;
}

export class ProjectService {
  constructor(
    private readonly uow: UnitOfWork,
    private readonly store: ProjectStore,
    private readonly library: LibraryStore,
    private readonly authorization: AuthorizationService,
    private readonly clock: Clock,
    private readonly ids: IdGenerator,
  ) {}
  private async project(context: ActorContext, id: string) {
    return this.uow.run(context.workspaceId, async (tx) => {
      const item = await tx.get(id);
      if (item.type !== "PROJECT" || item.deletedAt)
        throw new DomainError("NOT_FOUND");
      return item;
    });
  }
  /** Read-only compatibility boundary for originals created before first-class Files. */
  async legacyOriginal(context: ActorContext, id: string, version: number) {
    await this.authorization.require(context, "work:read");
    const material = await this.store.get(id);
    if (
      material.workspaceId !== context.workspaceId ||
      material.kind !== "FILE" ||
      material.deletedAt
    )
      throw new DomainError("NOT_FOUND");
    await this.project(context, material.projectId);
    if (!Number.isSafeInteger(version) || material.version !== version)
      throw new DomainError("VERSION_CONFLICT");
    return { material, base64: await this.store.file(id) };
  }
  private material(
    context: ActorContext,
    projectId: string,
    kind: ProjectMaterial["kind"],
    title: string,
    targetId: string | null,
  ): ProjectMaterial {
    return {
      id: this.ids.nextFor?.("PROJECT_MATERIAL") ?? this.ids.next(),
      workspaceId: context.workspaceId,
      projectId,
      kind,
      ownership: "OWNED",
      targetId,
      title:
        kind === "DOCUMENT" && title === ""
          ? "Untitled document"
          : requireTitle(title),
      mime: null,
      size: 0,
      version: 1,
      updatedBy: context.principalId,
      updatedAt: this.clock.now(),
      deletedAt: null,
    };
  }
  private binding(material: ProjectMaterial): ProjectKnowledgeBinding | null {
    if (material.kind !== "SPACE" || !material.targetId || material.deletedAt)
      return null;
    return {
      id: material.id,
      workspaceId: material.workspaceId,
      projectId: material.projectId,
      spaceId: material.targetId,
      ownership: material.ownership,
      role:
        material.role ??
        (material.ownership === "OWNED" ? "PRIMARY" : "REFERENCE"),
      inheritToChildren: material.inheritToChildren ?? false,
      version: material.version,
      createdBy: material.updatedBy,
      updatedAt: material.updatedAt,
    };
  }
  /** Called inside the same enclosing project/library mutation transaction. */
  private async stableCreation<T>(
    contextInput: ActorContext,
    materialId: string,
    targetId: string | null,
    operation: (service: ProjectService) => Promise<T>,
  ) {
    const context = structuredClone(contextInput);
    await this.authorization.require(context, "work:create");
    let ids = stableEntityIds(this.ids, "PROJECT_MATERIAL", materialId);
    if (targetId !== null) ids = stableEntityIds(ids, "LIBRARY", targetId);
    try {
      await this.store.get(materialId);
      throw new DomainError("VERSION_CONFLICT");
    } catch (error) {
      if (!(error instanceof DomainError) || error.code !== "NOT_FOUND")
        throw error;
    }
    if (targetId !== null) {
      try {
        await this.library.get(targetId);
        throw new DomainError("VERSION_CONFLICT");
      } catch (error) {
        if (!(error instanceof DomainError) || error.code !== "NOT_FOUND")
          throw error;
      }
    }
    return operation(
      new ProjectService(
        this.uow,
        this.store,
        this.library,
        this.authorization,
        this.clock,
        ids,
      ),
    );
  }
  createProjectSpaceWithStableIds(
    contextInput: ActorContext,
    materialId: string,
    targetId: string,
    inputValue: Parameters<ProjectService["createProjectSpace"]>[1],
  ) {
    const context = structuredClone(contextInput),
      input = structuredClone(inputValue);
    return this.stableCreation(context, materialId, targetId, (service) =>
      service.createProjectSpace(context, input),
    );
  }
  linkProjectSpaceWithStableId(
    contextInput: ActorContext,
    materialId: string,
    inputValue: Parameters<ProjectService["linkProjectSpace"]>[1],
  ) {
    const context = structuredClone(contextInput),
      input = structuredClone(inputValue);
    return this.stableCreation(context, materialId, null, (service) =>
      service.linkProjectSpace(context, input),
    );
  }
  linkWithStableId(
    contextInput: ActorContext,
    materialId: string,
    projectId: string,
    targetId: string,
  ) {
    const context = structuredClone(contextInput);
    return this.stableCreation(context, materialId, null, (service) =>
      service.link(context, projectId, targetId),
    );
  }
  createProjectDocumentWithStableIds(
    contextInput: ActorContext,
    materialId: string,
    targetId: string,
    inputValue: Parameters<ProjectService["createProjectDocument"]>[1],
  ) {
    const context = structuredClone(contextInput),
      input = structuredClone(inputValue);
    return this.stableCreation(context, materialId, targetId, (service) =>
      service.createProjectDocument(context, input),
    );
  }
  async listProjectSpaces(
    context: ActorContext,
    projectId: string,
    includeInherited = false,
  ): Promise<ProjectKnowledgeBinding[]> {
    await this.authorization.require(context, "work:read");
    await this.project(context, projectId);
    const direct = (await this.store.list())
      .filter((material) => material.projectId === projectId)
      .map((material) => this.binding(material))
      .filter((binding): binding is ProjectKnowledgeBinding => !!binding);
    if (!includeInherited) return direct;
    const projects = await this.uow.run(context.workspaceId, (tx) => tx.list());
    const ancestorIds = new Set<string>();
    let cursor = projects.find((item) => item.id === projectId);
    while (cursor?.parentProjectId) {
      ancestorIds.add(cursor.parentProjectId);
      cursor = projects.find((item) => item.id === cursor?.parentProjectId);
    }
    const inherited = (await this.store.list())
      .filter(
        (material) =>
          ancestorIds.has(material.projectId) && material.inheritToChildren,
      )
      .map((material) => this.binding(material))
      .filter((binding): binding is ProjectKnowledgeBinding => !!binding)
      .filter(
        (binding) => !direct.some((entry) => entry.spaceId === binding.spaceId),
      )
      .map((binding) => ({ ...binding, ownership: "LINKED" as const }));
    return [...direct, ...inherited];
  }
  async findWritableProjectSpace(context: ActorContext, projectId: string) {
    await this.authorization.require(context, "work:read");
    const [bindings, spaces] = await Promise.all([
      this.listProjectSpaces(context, projectId),
      this.library.listMetadata
        ? this.library.listMetadata()
        : this.library.list(),
    ]);
    return selectWritableProjectSpace(bindings, spaces);
  }
  async createProjectSpace(
    context: ActorContext,
    input: {
      projectId: string;
      title: string;
      role?: ProjectKnowledgeBinding["role"];
      inheritToChildren?: boolean;
    },
  ) {
    await this.authorization.require(context, "work:create");
    if (
      input.role &&
      !["PRIMARY", "SUPPORTING", "REFERENCE"].includes(input.role)
    )
      throw new DomainError("VALIDATION_ERROR");
    if (
      input.role === "PRIMARY" &&
      (await this.listProjectSpaces(context, input.projectId)).some(
        (entry) => entry.role === "PRIMARY",
      )
    )
      throw new DomainError("VALIDATION_ERROR");
    const project = await this.project(context, input.projectId);
    const library = new LibraryService(
      this.library,
      this.authorization,
      this.clock,
      this.ids,
    );
    const entry = await library.save(context, null, 0, {
      kind: "SPACE",
      spaceId: null,
      title: input.title,
      bodyMd: "",
    });
    const hasPrimary = (await this.store.list()).some(
      (material) =>
        this.binding(material)?.role === "PRIMARY" &&
        material.projectId === project.id,
    );
    const material = {
      ...this.material(context, project.id, "SPACE", entry.title, entry.id),
      role: input.role ?? (hasPrimary ? "SUPPORTING" : "PRIMARY"),
      inheritToChildren: input.inheritToChildren ?? false,
    };
    await this.store.save(material, 0);
    return this.binding(material)!;
  }
  async linkProjectSpace(
    context: ActorContext,
    input: {
      projectId: string;
      spaceId: string;
      role?: ProjectKnowledgeBinding["role"];
      inheritToChildren?: boolean;
    },
  ) {
    await this.authorization.require(context, "work:create");
    if (
      input.role &&
      !["PRIMARY", "SUPPORTING", "REFERENCE"].includes(input.role)
    )
      throw new DomainError("VALIDATION_ERROR");
    if (
      input.role === "PRIMARY" &&
      (await this.listProjectSpaces(context, input.projectId)).some(
        (entry) => entry.role === "PRIMARY",
      )
    )
      throw new DomainError("VALIDATION_ERROR");
    await this.project(context, input.projectId);
    const space = this.library.listMetadata
      ? (await this.library.listMetadata()).find(
          (entry) => entry.id === input.spaceId,
        )
      : await this.library.get(input.spaceId);
    if (
      !space ||
      space.workspaceId !== context.workspaceId ||
      space.deletedAt ||
      space.kind !== "SPACE"
    )
      throw new DomainError("NOT_FOUND");
    const existing = (await this.store.list()).some(
      (material) =>
        material.projectId === input.projectId &&
        material.kind === "SPACE" &&
        material.targetId === input.spaceId &&
        !material.deletedAt,
    );
    if (existing) throw new DomainError("VALIDATION_ERROR");
    const material = {
      ...this.material(
        context,
        input.projectId,
        "SPACE",
        space.title,
        space.id,
      ),
      ownership: "LINKED" as const,
      role: input.role ?? "REFERENCE",
      inheritToChildren: input.inheritToChildren ?? false,
    };
    await this.store.save(material, 0);
    return this.binding(material)!;
  }
  async unlinkProjectSpace(
    context: ActorContext,
    bindingId: string,
    version: number,
  ) {
    const material = await this.store.get(bindingId);
    if (material.kind !== "SPACE" || material.ownership !== "LINKED")
      throw new DomainError("FORBIDDEN");
    return this.setDeleted(context, bindingId, version, true);
  }
  async createProjectDocument(
    context: ActorContext,
    input: {
      projectId: string;
      spaceId: string;
      title: string;
      bodyMd: string;
      provenance?: "HUMAN" | "EXTERNAL_AI";
      aiPolicy?: LibraryInput["aiPolicy"];
    },
  ) {
    await this.authorization.require(context, "work:create");
    await this.project(context, input.projectId);
    const binding = (await this.store.list()).find(
      (material) =>
        material.projectId === input.projectId &&
        material.kind === "SPACE" &&
        material.targetId === input.spaceId &&
        !material.deletedAt,
    );
    if (!binding) throw new DomainError("FORBIDDEN");
    const library = new LibraryService(
      this.library,
      this.authorization,
      this.clock,
      this.ids,
      input.provenance ?? "HUMAN",
    );
    const document = await library.save(context, null, 0, {
      kind: "DOCUMENT",
      spaceId: input.spaceId,
      title: input.title,
      bodyMd: input.bodyMd,
      ...(input.aiPolicy ? { aiPolicy: input.aiPolicy } : {}),
    });
    await this.store.save(
      this.material(
        context,
        input.projectId,
        "DOCUMENT",
        document.title,
        document.id,
      ),
      0,
    );
    return document;
  }
  async link(context: ActorContext, projectId: string, targetId: string) {
    await this.authorization.require(context, "work:create");
    await this.project(context, projectId);
    const target = await this.library.get(targetId);
    if (target.deletedAt) throw new DomainError("NOT_FOUND");
    if (
      (await this.store.list()).some(
        (entry) =>
          !entry.deletedAt &&
          entry.projectId === projectId &&
          entry.targetId === targetId,
      )
    )
      throw new DomainError("VALIDATION_ERROR");
    const material = {
      ...this.material(
        context,
        projectId,
        target.kind,
        target.title,
        target.id,
      ),
      ownership: "LINKED" as const,
    };
    await this.store.save(material, 0);
    return material;
  }
  async upload(
    context: ActorContext,
    input: { projectId: string; name: string; mime: string; base64: string },
  ) {
    await this.authorization.require(context, "work:create");
    await this.project(context, input.projectId);
    if (
      !/^[A-Za-z0-9+/]*={0,2}$/.test(input.base64) ||
      input.base64.length % 4 !== 0 ||
      input.base64.length > 2796204 ||
      !input.base64.length ||
      /[\x00-\x1f/\\]/.test(input.name) ||
      input.name.length > 120 ||
      !/^[\w.+-]+\/[\w.+-]+$/.test(input.mime)
    )
      throw new DomainError("VALIDATION_ERROR");
    const size =
      (input.base64.length * 3) / 4 -
      (input.base64.endsWith("==") ? 2 : input.base64.endsWith("=") ? 1 : 0);
    if (size > 2097152) throw new DomainError("VALIDATION_ERROR");
    const material = {
      ...this.material(context, input.projectId, "FILE", input.name, null),
      mime: input.mime,
      size,
    };
    await this.store.save(material, 0, input.base64);
    return material;
  }
  async setDeleted(
    context: ActorContext,
    id: string,
    version: number,
    deleted: boolean,
  ) {
    await this.authorization.require(
      context,
      deleted ? "work:delete" : "work:update",
    );
    const old = await this.store.get(id);
    if (!Number.isSafeInteger(version) || old.version !== version)
      throw new DomainError("VERSION_CONFLICT");
    if (typeof deleted !== "boolean") throw new DomainError("VALIDATION_ERROR");
    await this.project(context, old.projectId);
    if (old.kind === "SPACE" && old.ownership === "OWNED")
      throw new DomainError("FORBIDDEN");
    if (old.ownership === "OWNED" && old.kind === "DOCUMENT" && old.targetId) {
      try {
        const entry = await this.library.get(old.targetId);
        await new LibraryService(
          this.library,
          this.authorization,
          this.clock,
          this.ids,
        ).setDeleted(context, entry.id, entry.version, deleted);
      } catch (error) {
        // Metadata-only replicas still allow a project document to leave the
        // project tree. Body content is never rewritten; a later online sync
        // hydrates it if needed.
        if (
          !(error instanceof LocalBodyUnavailableError) ||
          !this.library.getMetadata ||
          !this.library.saveMetadata
        )
          throw error;
        const entry = await this.library.getMetadata(old.targetId);
        await this.library.saveMetadata(
          {
            ...entry,
            version: entry.version + 1,
            updatedAt: this.clock.now(),
            updatedBy: context.principalId,
            deletedAt: deleted ? this.clock.now() : null,
          },
          entry.version,
        );
      }
    }
    const material = {
      ...old,
      version: version + 1,
      updatedBy: context.principalId,
      updatedAt: this.clock.now(),
      deletedAt: deleted ? this.clock.now() : null,
    };
    await this.store.save(material, version);
    return material;
  }
}
