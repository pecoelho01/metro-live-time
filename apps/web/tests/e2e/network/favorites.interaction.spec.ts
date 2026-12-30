import type { Page } from "@playwright/test";
import { expect, test } from "../fixtures/test";
import {
  defaultFavoriteGroup,
  homeFavoriteGroup,
  lisbonFavoriteGroups,
  readFavoriteGroups,
  seedLocalStorage,
} from "../fixtures/storage";
import { expectGlass, expectNoNestedGlass, expectOpaqueSurface } from "../helpers/glass";

const MARQUES_DE_POMBAL_PATH = "/lisboa/estacoes/marques-de-pombal";
const MARQUES_DE_POMBAL_FAVORITE = lisbonFavoriteGroups([defaultFavoriteGroup(["MP"])]);
// O cartão de favoritos só aparece com estações guardadas; o grupo por defeito mantém-no visível sem o grupo Casa.
const HOME_GROUP_WITH_MARQUES_DE_POMBAL = lisbonFavoriteGroups([
  defaultFavoriteGroup(["MP"]),
  homeFavoriteGroup(["MP"]),
]);
const EMPTY_HOME_GROUP = lisbonFavoriteGroups([
  defaultFavoriteGroup([]),
  homeFavoriteGroup([]),
]);

async function openGroupDialog(page: Page, groupName: string) {
  await page.getByRole("button", { name: `Editar grupo ${groupName}` }).click();
  const dialog = page.getByRole("dialog", { name: "Editar grupo" });
  await expect(dialog).toBeVisible();
  return dialog;
}

test.describe("favoritos", () => {
  test("o pop-up de guardar é de vidro, sobre um painel opaco", async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);
    await page.locator(".results").getByRole("button", { name: "Guardar estação" }).click();

    await expectGlass(page.getByRole("dialog", { name: "Guardar estação" }));
    await expectOpaqueSurface(page.locator(".results.visible"));
    await expectNoNestedGlass(page);
  });

  test("guarda a estação num grupo novo a partir do pop-up", async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);

    await page.locator(".results").getByRole("button", { name: "Guardar estação" }).click();
    const saveDialog = page.getByRole("dialog", { name: "Guardar estação" });
    await saveDialog.getByLabel("Nome do novo grupo").fill("Casa");
    await saveDialog.getByRole("button", { name: "Criar e guardar" }).click();

    await expect(saveDialog).toBeHidden();
    await expect(page.locator(".results").getByRole("button", { name: "Abrir opções do favorito" })).toBeVisible();
    await page.getByRole("link", { name: "Mudar estação" }).click();
    await expect(page.locator(".favorites-card").getByText("Casa", { exact: true })).toBeVisible();
  });

  test("fecha o pop-up sem guardar", async ({ page }) => {
    await page.goto(MARQUES_DE_POMBAL_PATH);

    await page.locator(".results").getByRole("button", { name: "Guardar estação" }).click();
    await page.getByRole("button", { name: "Fechar pop-up" }).click();

    await expect(page.getByRole("dialog")).toBeHidden();
  });

  test("remove uma estação de um grupo", async ({ page }) => {
    await seedLocalStorage(page, MARQUES_DE_POMBAL_FAVORITE);
    await page.goto("/lisboa");

    await page.getByRole("button", { name: "Remover Marquês de Pombal do grupo" }).click();

    await expect(page.getByRole("button", { name: "Marquês de Pombal", exact: true })).toBeHidden();
  });

  test("abre uma estação favorita", async ({ page }) => {
    await seedLocalStorage(page, MARQUES_DE_POMBAL_FAVORITE);
    await page.goto("/lisboa");

    await page.locator(".favorites-card").getByRole("button", { name: "Marquês de Pombal", exact: true }).click();

    await expect(page).toHaveURL(/\/lisboa\/estacoes\/marques-de-pombal$/);
  });

  test("cria um grupo vazio", async ({ page }) => {
    await seedLocalStorage(page, MARQUES_DE_POMBAL_FAVORITE);
    await page.goto("/lisboa");

    const groupForm = page.locator(".favorite-group-form");
    await groupForm.getByLabel("Nome do novo grupo").fill("Trabalho");
    await groupForm.getByRole("button", { name: "Criar grupo" }).click();

    await expect(page.locator(".favorite-group").getByText("Trabalho", { exact: true })).toBeVisible();
  });

  test("muda o nome de um grupo", async ({ page }) => {
    await seedLocalStorage(page, HOME_GROUP_WITH_MARQUES_DE_POMBAL);
    await page.goto("/lisboa");

    const dialog = await openGroupDialog(page, "Casa");
    await dialog.getByRole("textbox", { name: "Nome" }).fill("Trabalho");
    await dialog.getByRole("button", { name: "Fechar" }).click();

    await expect(dialog).toBeHidden();
    await expect(page.locator(".favorite-group__heading strong")).toHaveText(["Os meus favoritos", "Trabalho"]);
  });

  test("elimina um grupo", async ({ page }) => {
    await seedLocalStorage(page, HOME_GROUP_WITH_MARQUES_DE_POMBAL);
    await page.goto("/lisboa");

    const dialog = await openGroupDialog(page, "Casa");
    await dialog.getByRole("button", { name: "Eliminar grupo" }).click();

    await expect(dialog).toBeHidden();
    await expect(page.locator(".favorite-group__heading strong")).toHaveText(["Os meus favoritos"]);
    await expect(page.locator(".favorites-heading").getByText("Favoritos", { exact: true })).toBeFocused();
  });

  test("escolhe o ícone e a cor de um grupo", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await seedLocalStorage(page, HOME_GROUP_WITH_MARQUES_DE_POMBAL);
    await page.goto("/lisboa");

    const dialog = await openGroupDialog(page, "Casa");
    await dialog.getByRole("radio", { name: "Ginásio" }).check();
    await dialog.getByRole("radio", { name: "Ameixa" }).check();
    await expect(dialog.locator(".favorite-group-dialog__swatch[data-color='plum']"))
      .toHaveCSS("background-color", "rgb(116, 57, 111)");
    // O toque no fundo escurecido, fora do diálogo, fecha-o.
    await page.mouse.click(5, 5);

    await expect(dialog).toBeHidden();
    await expect(page.getByRole("button", { name: "Editar grupo Casa" })).toBeFocused();
    const badge = page.locator(".favorite-group").filter({ hasText: "Casa" }).locator(".favorite-group-icon");
    await expect(badge).toHaveAttribute("data-color", "plum");
    await expect(badge).toHaveCSS("background-color", "rgb(116, 57, 111)");
    expect((await readFavoriteGroups(page))[1]).toMatchObject({ icon: "gym", color: "plum" });
  });

  test("reordena os grupos, também o grupo por defeito", async ({ page }) => {
    await seedLocalStorage(page, HOME_GROUP_WITH_MARQUES_DE_POMBAL);
    await page.goto("/lisboa");

    const dialog = await openGroupDialog(page, "Os meus favoritos");
    await expect(dialog.getByRole("status")).toHaveText("Posição 1 de 2");
    const moveDown = dialog.getByRole("button", { name: "Descer" });
    await moveDown.click();

    await expect(dialog.getByRole("status")).toHaveText("Posição 2 de 2");
    await expect(moveDown).toHaveAttribute("aria-disabled", "true");
    await expect(page.locator(".favorite-group__heading strong")).toHaveText(["Casa", "Os meus favoritos"]);
  });

  test("o grupo por defeito não muda de nome nem é eliminado", async ({ page }) => {
    await seedLocalStorage(page, HOME_GROUP_WITH_MARQUES_DE_POMBAL);
    await page.goto("/lisboa");

    const dialog = await openGroupDialog(page, "Os meus favoritos");

    await expect(dialog.getByRole("textbox", { name: "Nome" })).toBeDisabled();
    await expect(dialog.getByText("Este grupo não pode mudar de nome nem ser eliminado.")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Eliminar grupo" })).toHaveCount(0);
  });

  test("arrastar do campo para o fundo não fecha o diálogo", async ({ page }) => {
    await seedLocalStorage(page, HOME_GROUP_WITH_MARQUES_DE_POMBAL);
    await page.goto("/lisboa");
    const dialog = await openGroupDialog(page, "Casa");
    // Durante a animação de entrada, o campo ainda está a mover-se.
    await dialog.evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
    const nameBox = await dialog.getByRole("textbox", { name: "Nome" }).boundingBox();
    if (!nameBox) throw new Error("O campo do nome tem de estar visível.");

    await page.mouse.move(nameBox.x + nameBox.width / 2, nameBox.y + nameBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(5, 5);
    await page.mouse.up();

    await expect(dialog).toBeVisible();
  });

  test("o diálogo de editar grupo é de vidro, sobre cartões opacos", async ({ page }) => {
    await seedLocalStorage(page, HOME_GROUP_WITH_MARQUES_DE_POMBAL);
    await page.goto("/lisboa");

    const dialog = await openGroupDialog(page, "Casa");

    await expectGlass(dialog);
    await expectOpaqueSurface(page.locator(".favorite-group").first());
    await expectNoNestedGlass(page);
  });

  test("guarda a estação num grupo existente com o sentido escolhido", { tag: "@todos-dispositivos" }, async ({ page }) => {
    await seedLocalStorage(page, EMPTY_HOME_GROUP);
    await page.goto(MARQUES_DE_POMBAL_PATH);

    await page.locator(".results").getByRole("button", { name: "Guardar estação" }).click();
    const saveDialog = page.getByRole("dialog", { name: "Guardar estação" });
    await saveDialog.getByLabel("Sentido").selectOption({ label: "Amarela · Odivelas" });
    await saveDialog.getByLabel("Guardar num grupo").selectOption({ label: "Casa" });
    await saveDialog.getByRole("button", { name: "Guardar no grupo" }).click();

    await expect(saveDialog).toBeHidden();
    await expect(page.locator(".results").getByRole("button", { name: "Abrir opções do favorito" })).toBeVisible();
  });

  test("Guardar no grupo fica desativado até escolher um grupo", async ({ page }) => {
    await seedLocalStorage(page, EMPTY_HOME_GROUP);
    await page.goto(MARQUES_DE_POMBAL_PATH);

    await page.locator(".results").getByRole("button", { name: "Guardar estação" }).click();

    // Só depois do carregamento, para o botão não estar desativado por causa dos sentidos.
    await expect(page.getByRole("dialog").getByRole("button", { name: "Criar e guardar" })).toBeEnabled();
    await expect(page.getByRole("dialog").getByRole("button", { name: "Guardar no grupo" })).toBeDisabled();
  });

  test("remove a estação dos favoritos a partir do pop-up", async ({ page }) => {
    await seedLocalStorage(page, MARQUES_DE_POMBAL_FAVORITE);
    await page.goto(MARQUES_DE_POMBAL_PATH);

    await page.locator(".results").getByRole("button", { name: "Abrir opções do favorito" }).click();
    await page.getByRole("dialog", { name: "Opções do favorito" }).getByRole("button", { name: "Remover dos favoritos" })
      .click();

    await expect(page.getByRole("dialog")).toBeHidden();
    await expect(page.locator(".results").getByRole("button", { name: "Guardar estação" })).toBeVisible();
  });
});
