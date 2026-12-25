# Connect Instagram

About fifteen minutes. You need an Instagram **professional** account (Business or Creator) and a Facebook login for Meta's developer site.

Since October 2026 Meta gives new apps only one way in, called **Unified Login**. It needs a **business portfolio**. That is a free folder at Meta for your business. You do not have to verify a company.

Meta moves these menus around. If a name is different, look for the closest one, and tell us in an issue.

1. Open [developers.facebook.com/apps](https://developers.facebook.com/apps) and press **Create App**. Any name works. As the use case, choose **Manage messaging & content on Instagram**.
2. Open **Use cases**, press **Customize**, then **API setup with Unified login**. Press **Business portfolio** and choose yours, or create one. You can press **Verify later**.
3. Open **Permissions and features** and press **Add** on these three only:
   - `instagram_basic`
   - `instagram_content_publish`
   - `instagram_manage_insights`
4. In the menu on the left, open **Facebook Login for Business**, **Configurations**, and press **Create configuration**:
   - Access token: **System-user access token**, and **Never** for when it ends.
   - Assets: **Instagram accounts**, and tick **Asset Required**.
   - Permissions: the three from step 3.

   Making it yourself matters. Meta's ready-made one also asks for your messages, comments and ads, and Postwala needs none of them.
5. Go back to **API setup with Unified login**. Your configuration is selected. Under **Redirect URL**, add your address and press **Save**:

   ```text
   https://YOUR-SITE/api/social/callback/instagram
   ```

6. Copy the **Configuration ID** into `META_CONFIG_ID`. Under **App settings**, **Basic**, copy the **App ID** into `META_APP_ID` and the **App secret** into `META_APP_SECRET`.
7. Deploy again, then press **Connect** in Postwala. Choose your portfolio and **one** Instagram account.

You should not need Meta's app review: their pages say Standard Access is enough when an app only serves accounts you own or manage.
