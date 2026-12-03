package com.admost.sdk

interface AdmostInitializationListener {
    fun onInitializationSuccess()
    fun onInitializationFailed(error: String)
}
