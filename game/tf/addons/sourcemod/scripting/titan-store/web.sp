// titan-store: website hand-offs (legacy titan/item/function/command.sp and
// titan/item/shop/cart.sp): pages that only exist on the website open in the
// MOTD. The base URL is the `titan_store_web_url` cvar. Commands registered in
// command.sp whose handlers live in other legacy files stay with those files'
// owners (sm_ch… → titan/item/inventory/chest.sp, sm_ex… → titan/help.sp,
// sm_trade… → titan/item/trade.sp). Command_TradeOffers was never registered.

enum struct WebCommand
{
	char path[24];
	char title[24];
}

static StringMap s_WebCommands; // command → WebCommand

static void Web_Register(const char[] path, const char[] title, const char[] commands)
{
	char names[8][32];
	int count = ExplodeString(commands, ",", names, sizeof(names), sizeof(names[]));
	WebCommand cmd;
	strcopy(cmd.path, sizeof(cmd.path), path);
	strcopy(cmd.title, sizeof(cmd.title), title);
	for (int i = 0; i < count; i++)
	{
		s_WebCommands.SetArray(names[i], cmd, sizeof(cmd));
		RegConsoleCmd(names[i], Command_Web, "Open this page of the website");
	}
}

void Web_Init()
{
	s_WebCommands = new StringMap();
	Web_Register("/cart", "Shopping Cart", "sm_cart,sm_shoppingcart");
	if (!g_cvWebCommands.BoolValue)
	{
		return;
	}
	Web_Register("/cards", "Trading Cards", "sm_card,sm_cards");
	Web_Register("/collection", "Collection", "sm_collection,sm_collections");
	Web_Register("/lottery", "Lottery", "sm_luck,sm_lucky,sm_lot,sm_lottery");
	Web_Register("/gifts", "Gifts", "sm_gift,sm_gifts,sm_send,sm_transfer");
	Web_Register("/giveaways", "Giveaways", "sm_give,sm_giveaway,sm_giveaways");
	Web_Register("/market", "Marketplace", "sm_bm,sm_dm,sm_market,sm_ls,sm_listings");
	Web_Register("/market/posts", "Trade Posts", "sm_posts,sm_tradeposts");
	Web_Register("/promotions", "Promotions", "sm_prom,sm_promo,sm_promotion,sm_promotions");
}

public Action Command_Web(int client, int args)
{
	if (!Store_IsHuman(client))
	{
		return Plugin_Handled;
	}
	char command[32];
	GetCmdArg(0, command, sizeof(command));
	WebCommand cmd;
	if (s_WebCommands.GetArray(command, cmd, sizeof(cmd)))
	{
		if (StrEqual(cmd.path, "/lottery") || StrEqual(cmd.path, "/giveaways"))
		{
			Action gate;
			if (!TitanArcade_Command(client, gate))
			{
				return gate;
			}
		}
		Web_Open(client, cmd.title, cmd.path);
	}
	return Plugin_Handled;
}

void Web_Open(int client, const char[] title, const char[] path)
{
	char url[256];
	Store_WebUrl(path, url, sizeof(url));
	Titan_ShowMOTD(client, title, url);
}
