"use client"

import type React from "react"

import { useAdminState } from "@/hooks/use-admin-state"
import { useRef, useState } from "react"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

export function AdminAccessTrigger() {
  const { adminMode, hasAdminAccess, verifyAdminPassword, enterAdminMode, exitAdminMode } = useAdminState()
  const [showDialog, setShowDialog] = useState(false)
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const accessButtonRef = useRef<HTMLButtonElement>(null)

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (adminMode) {
      event.preventDefault()
      exitAdminMode()
      return
    }

    if (hasAdminAccess && enterAdminMode()) {
      event.preventDefault()
    }
  }

  const handleOpenChange = (open: boolean) => {
    setShowDialog(open)
    if (!open) {
      setPassword("")
      setError("")
    }
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (verifyAdminPassword(password)) {
      handleOpenChange(false)
    } else {
      setError("Incorrect password")
    }
  }

  return (
    <div className="mt-2 flex justify-center">
      <div
        onClick={() => accessButtonRef.current?.click()}
        className="fixed bottom-0 right-0 z-50 h-10 w-10 cursor-default opacity-0"
        aria-hidden="true"
        title="Admin Access"
      />
      <Dialog open={showDialog} onOpenChange={handleOpenChange}>
        <DialogTrigger asChild>
          <Button
            ref={accessButtonRef}
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 text-xs text-muted-foreground"
            aria-haspopup={adminMode || hasAdminAccess ? undefined : "dialog"}
            aria-expanded={adminMode || hasAdminAccess ? undefined : showDialog}
            onClick={handleClick}
          >
            {adminMode ? "Exit Command mode" : hasAdminAccess ? "Enter Command mode" : "Command sign in"}
          </Button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-[425px]">
          <DialogHeader>
            <DialogTitle>Command sign in</DialogTitle>
            <DialogDescription>Enter your password to open Command mode.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit}>
            <div className="grid gap-4 py-4">
              <div className="grid grid-cols-4 items-center gap-4">
                <Label htmlFor="password" className="text-right">
                  Password
                </Label>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? "command-password-error" : undefined}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value)
                    setError("")
                  }}
                  className="col-span-3"
                />
              </div>
              {error && <p id="command-password-error" role="alert" className="text-red-500 text-sm text-center">{error}</p>}
            </div>
            <DialogFooter>
              <Button type="submit">Enter Command mode</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
