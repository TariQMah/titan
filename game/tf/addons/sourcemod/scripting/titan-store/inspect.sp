// titan-store: item panel (legacy titan/item/shop/inspect.sp): description,
// cost of 1x / 5x (−5 %) / 10x (−15 %) at the sale price, purchase buttons
// enabled when the wallet covers them, "Add to Cart", back to the list.

#define INSPECT_CACHE_SECONDS 3600
/** Served locally while this young (titan-api freshSeconds): no round trip. */
#define INSPECT_FRESH_SECONDS 300

void Inspect_Show(int client, const char[] id)
{
	CatalogItem item;
	if (!Catalog_Find(id, item))
	{
		Titan_PrintToChat(client, "This item is no longer sold in the shop.");
		Menus_Back(client);
		return;
	}
	strcopy(g_sSelected[client], sizeof(g_sSelected[]), id);
	if (g_cvPreview.BoolValue && CommandExists("sm_preview"))
	{
		// legacy PreviewItem(): the preview itself belongs to titan-items
		FakeClientCommandEx(client, "sm_preview %s", id);
	}
	char path[64];
	Format(path, sizeof(path), "/catalog/items/%s", id);
	DataPack pack = new DataPack();
	pack.WriteCell(GetClientUserId(client));
	pack.WriteCell(++g_iInspectSerial[client]);
	pack.WriteString(id);
	TitanAPI_Get(path, null, Inspect_OnDetail, pack, INSPECT_CACHE_SECONDS, 0, INSPECT_FRESH_SECONDS);
}

public void Inspect_OnDetail(int httpStatus, JSON body, const char[] error, any data)
{
	DataPack pack = view_as<DataPack>(data);
	pack.Reset();
	int client = GetClientOfUserId(pack.ReadCell());
	int serial = pack.ReadCell();
	char id[STORE_ID_LEN];
	pack.ReadString(id, sizeof(id));
	delete pack;
	if (client == 0 || serial != g_iInspectSerial[client])
	{
		return;
	}
	char description[1024];
	JSONObject root = view_as<JSONObject>(body);
	if (httpStatus == 200 && root != null && root.HasKey("description"))
	{
		root.GetString("description", description, sizeof(description));
		TitanAPI_SanitizeRemoteText(description, sizeof(description));
		// One shared explanation per item type, kept on the server (item-schema).
		char explanation[256];
		if (root.HasKey("typeExplanation"))
		{
			root.GetString("typeExplanation", explanation, sizeof(explanation));
			TitanAPI_SanitizeRemoteText(explanation, sizeof(explanation));
		}
		if (explanation[0] != '\0')
		{
			if (description[0] != '\0')
			{
				StrCat(description, sizeof(description), "\n \n");
			}
			StrCat(description, sizeof(description), explanation);
		}
	}
	Inspect_Panel(client, id, description);
}

static void Inspect_CostLine(Panel panel, const CatalogItem item, int quantity, int credits)
{
	int unit = Store_UnitPrice(item);
	int total = Store_BulkTotal(unit, quantity);
	char cost[24], line[96];
	Store_FormatCents(total, cost, sizeof(cost));
	int bulk = quantity == 10 ? STORE_BULK_10 : (quantity == 5 ? STORE_BULK_5 : 0);
	if (item.sale > 0.0 && bulk > 0)
	{
		Format(line, sizeof(line), "Cost: %s (-%.0f%%, bulk -%d%%)", cost, item.sale * 100.0, bulk);
	}
	else if (item.sale > 0.0)
	{
		Format(line, sizeof(line), "Cost: %s (-%.0f%%)", cost, item.sale * 100.0);
	}
	else if (bulk > 0)
	{
		Format(line, sizeof(line), "Cost: %s (bulk -%d%%)", cost, bulk);
	}
	else
	{
		Format(line, sizeof(line), "Cost: %s", cost);
	}
	panel.DrawItem(line, ITEMDRAW_RAWLINE);
	Format(line, sizeof(line), "Purchase %dx", quantity);
	panel.DrawItem(line, credits >= total ? ITEMDRAW_DEFAULT : ITEMDRAW_DISABLED);
	panel.DrawItem(" ", ITEMDRAW_RAWLINE);
}

void Inspect_Panel(int client, const char[] id, const char[] description)
{
	CatalogItem item;
	if (!Catalog_Find(id, item))
	{
		Titan_PrintToChat(client, "This item is no longer sold in the shop.");
		return;
	}
	char display[160], kind[96], title[1400];
	Store_DisplayName(item.quality, item.name, display, sizeof(display));
	// TF2 style "Level 1-100 Trail": a bought copy rolls its level on the server.
	if (item.lmin > 0 && item.lmax > item.lmin)
	{
		Format(kind, sizeof(kind), "Level %d-%d %s", item.lmin, item.lmax, item.type);
	}
	else if (item.lmin > 0)
	{
		Format(kind, sizeof(kind), "Level %d %s", item.lmin, item.type);
	}
	else
	{
		strcopy(kind, sizeof(kind), item.type);
	}
	Format(title, sizeof(title), "%s\n%s\n \n%s\n \n", display, kind, description);
	Titan_RemoveHexColors(title, sizeof(title));

	int credits = Store_GetCredits(client);
	Panel panel = new Panel();
	panel.SetTitle(title);
	Inspect_CostLine(panel, item, 1, credits);
	Inspect_CostLine(panel, item, 5, credits);
	Inspect_CostLine(panel, item, 10, credits);
	panel.DrawItem("Add to Cart");
	panel.DrawItem(" ", ITEMDRAW_RAWLINE);
	panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	panel.DrawItem(" ", ITEMDRAW_NOTEXT);
	panel.DrawItem("[< Back]", ITEMDRAW_CONTROL);
	panel.DrawItem("[>]", ITEMDRAW_DISABLED);
	panel.DrawItem("[X]", ITEMDRAW_CONTROL);
	panel.Send(client, Inspect_PanelHandler, MENU_TIME_FOREVER);
	delete panel;
}

public int Inspect_PanelHandler(Menu menu, MenuAction action, int client, int param)
{
	if (action != MenuAction_Select || !Store_IsHuman(client))
	{
		return 0;
	}
	switch (param)
	{
		case 1:
		{
			Purchase_Start(client, g_sSelected[client], 1);
		}
		case 2:
		{
			Purchase_Start(client, g_sSelected[client], 5);
		}
		case 3:
		{
			Purchase_Start(client, g_sSelected[client], 10);
		}
		case 4:
		{
			Purchase_AddToCart(client, g_sSelected[client]);
		}
		case 8:
		{
			Menus_Back(client);
		}
	}
	return 0;
}
