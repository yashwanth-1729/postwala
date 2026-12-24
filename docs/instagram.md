# Connect Instagram

About ten minutes. You need an Instagram **professional** account (Business or Creator) and a Facebook login for Meta's developer site.

Meta moves these menus around. If a name is different, look for the closest one, and tell us in an issue.

1. Open [developers.facebook.com/apps](https://developers.facebook.com/apps) and press **Create App**. Choose **Other**, then **Business**. Any name works.
2. Find **Instagram** in the list and press **Set up**. You land on **API setup with Instagram login**.
3. Under **Generate access tokens**, press **Add account** and log in to the Instagram account you post from. You can ignore the token it shows.
4. Under **Set up Instagram business login**, press **Set up** and add your address:

   ```text
   https://YOUR-SITE/api/social/callback/instagram
   ```

   If it asks for a deauthorize address and a data deletion address, use your site's address for both.
5. Open **Business login settings**. Copy **Instagram App ID** into `INSTAGRAM_APP_ID` and **Instagram app secret** into `INSTAGRAM_APP_SECRET`. These are not the app ID and secret at the top of Meta's dashboard.
6. Deploy again, then press **Connect** in Postwala.

You should not need Meta's app review: their pages say Standard Access is enough when an app only serves accounts you own or manage.

The login lasts 60 days. Postwala renews it by itself once 30 days are left.
