import { PrismaClient } from '@prisma/client';
import { PERMISSION_CATALOG } from '@shapeiro/contracts';
import { importExerciseCatalog } from '../src/modules/exercises/exercise-catalog';
import { syncSystemRoles } from '../src/modules/roles/system-roles';

const prisma = new PrismaClient();

async function main() {
  // O catálogo compartilhado inclui permissões da Fase 0 e da Gestão Central.
  // Falhar antes de gravar evita um seed parcial se houver chaves duplicadas.
  const keys = PERMISSION_CATALOG.map(({ key }) => key);
  if (new Set(keys).size !== keys.length) {
    throw new Error('Catálogo RBAC contém chaves de permissão duplicadas');
  }

  for (const permission of PERMISSION_CATALOG) {
    await prisma.permission.upsert({
      where: { key: permission.key },
      update: {
        resource: permission.resource,
        action: permission.action,
        description: permission.description,
      },
      create: {
        key: permission.key,
        resource: permission.resource,
        action: permission.action,
        description: permission.description,
      },
    });
  }

  console.log(`Seed: ${PERMISSION_CATALOG.length} permissões RBAC sincronizadas.`);

  // Perfis fixos da academia única (ADR-007); não apaga perfis antigos nem usuários
  const roles = await syncSystemRoles(prisma);
  console.log(`Seed: perfis Dono, Professor e Recepção conferidos em ${roles.organizations} academia(s) `
    + `(${roles.created} criado(s), ${roles.updated} atualizado(s)).`);

  // Biblioteca de exercícios (Fase 2): catálogo livre do wger, igual para toda instalação
  const catalog = await importExerciseCatalog(prisma);
  console.log(`Seed: catálogo de exercícios com ${catalog.created + catalog.updated} exercício(s) e ${catalog.media} mídia(s) `
    + `(${catalog.created} novo(s), ${catalog.retired} aposentado(s)).`);
}

main()
  .catch((error) => {
    console.error('Erro ao executar seed Prisma:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
