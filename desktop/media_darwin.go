//go:build darwin

package main

// media_darwin.m answers the web view when a page asks for the microphone.
// Wails leaves that question unanswered, so getUserMedia would wait forever.

/*
#cgo LDFLAGS: -framework WebKit
*/
import "C"
