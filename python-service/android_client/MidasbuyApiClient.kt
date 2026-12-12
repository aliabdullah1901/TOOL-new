package com.example.pubgmtopup.network

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import retrofit2.Response
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.Path
import java.util.concurrent.TimeUnit

data class PlayerLookupRequest(
    val player_id: String
)

data class PlayerLookupResponse(
    val status: String,
    val nickname: String? = null,
    val message: String? = null
)

interface MidasbuyApiService {
    @POST("api/v1/player/lookup")
    suspend fun lookupPlayerPost(
        @Body body: PlayerLookupRequest,
        @Header("X-API-Key") apiKey: String? = null
    ): Response<PlayerLookupResponse>

    @GET("api/v1/player/{playerId}")
    suspend fun lookupPlayerGet(
        @Path("playerId") playerId: String,
        @Header("X-API-Key") apiKey: String? = null
    ): Response<PlayerLookupResponse>
}

object MidasbuyClient {
    private const val BASE_URL = "https://your-fastapi-server.example.com/"

    private val okHttpClient: OkHttpClient by lazy {
        OkHttpClient.Builder()
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(60, TimeUnit.SECONDS) // Accommodates Render cold starts + dynamic Playwright wait
            .writeTimeout(20, TimeUnit.SECONDS)
            .retryOnConnectionFailure(true)
            .build()
    }

    val api: MidasbuyApiService by lazy {
        Retrofit.Builder()
            .baseUrl(BASE_URL)
            .client(okHttpClient)
            .addConverterFactory(GsonConverterFactory.create())
            .build()
            .create(MidasbuyApiService::class.java)
    }

    suspend fun fetchNickname(playerId: String, apiKey: String? = null): Result<String> =
        withContext(Dispatchers.IO) {
            try {
                val response = api.lookupPlayerPost(PlayerLookupRequest(playerId), apiKey)
                val body = response.body()
                if (body?.status == "success" && !body.nickname.isNullOrBlank()) {
                    Result.success(body.nickname)
                } else {
                    Result.failure(Exception(body?.message ?: "HTTP ${response.code()} lookup failed"))
                }
            } catch (e: Exception) {
                Result.failure(e)
            }
        }
}
